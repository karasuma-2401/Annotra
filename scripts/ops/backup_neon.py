"""Windows operator backup. Verify only in a fresh disposable PostgreSQL cluster."""

import hashlib
import os
import re
import subprocess
import sys
from datetime import UTC, datetime
from pathlib import Path

import sqlalchemy as sa
from dotenv import dotenv_values

from backend.infrastructure.database import studio_engine
from scripts.ops.check_access import HOST
from tests.integration.check_postgres import local_postgres

TOOLS = Path("C:/Program Files/PostgreSQL/18/bin")
TABLES = {
    "studio_job",
    "studio_action",
    "revision",
    "studio_member",
    "studio_session",
    "studio_project",
    "studio_sample",
    "studio_setting",
    "studio_comment",
    "studio_sample_tag",
    "studio_snapshot",
    "studio_api_token",
}


def pg(tool, url, flags, stdin=None):
    env = {k: v for k, v in os.environ.items() if not k.startswith("PG")}
    env.update(
        PGUSER=url.username,
        PGPASSWORD=url.password,
        PGHOST=url.host,
        PGDATABASE=url.database,
        PGPORT=str(url.port or 5432),
        PGCONNECT_TIMEOUT="15",
        PGSSLMODE="disable" if url.host == "127.0.0.1" else "require",
    )
    if url.host != "127.0.0.1":
        env.update(
            PGCHANNELBINDING="require", PGOPTIONS="-c default_transaction_read_only=on"
        )
    return subprocess.run(
        [TOOLS / (tool + ".exe"), "--no-password", *flags],
        env=env,
        input=stdin,
        capture_output=True,
        timeout=240,
        check=True,
    ).stdout


def protect(raw, unlock=False):
    operation = "Unprotect" if unlock else "Protect"
    command = """Add-Type -AssemblyName System.Security
$ErrorActionPreference="Stop"
$m=[IO.MemoryStream]::new()
[Console]::OpenStandardInput().CopyTo($m)
$b=[Security.Cryptography.ProtectedData]::OPERATION($m.ToArray(),$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)
[Console]::OpenStandardOutput().Write($b,0,$b.Length)"""
    result = subprocess.run(
        [
            "powershell.exe",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            command.replace("OPERATION", operation),
        ],
        input=raw,
        capture_output=True,
        check=True,
    ).stdout
    if not result:
        raise ValueError("empty")
    return result


def verify(path):
    data = path.read_bytes()
    if (
        hashlib.sha256(data).hexdigest()
        != path.with_suffix(".sha256").read_text().strip()
    ):
        raise ValueError("Checksum")
    raw = protect(data, True)
    with local_postgres() as url:
        # Keep the original Neon dump intact. Only omit Neon-specific
        # column metadata in the isolated vanilla PostgreSQL schema.
        flags = ["--no-owner", "--no-acl"]
        schema = pg("pg_restore", url, [*flags, "--section=pre-data", "-f", "-"], raw)
        schema = re.sub(
            rb"(?m)^ALTER TABLE ONLY public\.[a-z_]+ ALTER COLUMN [a-z_]+ SET \(pg_attver=[0-9]+\);\r?$",
            b"",
            schema,
        )
        pg("psql", url, ["-X", "--set=ON_ERROR_STOP=1", "--single-transaction"], schema)
        pg(
            "pg_restore",
            url,
            [
                *flags,
                "--dbname=postgres",
                "--single-transaction",
                "--section=data",
                "--section=post-data",
            ],
            raw,
        )
        db = studio_engine(url)
        try:
            if set(sa.inspect(db).get_table_names(schema="public")) != TABLES:
                raise ValueError("Schema")
            with db.connect() as conn:
                if conn.scalar(sa.text("select count(*) from studio_session")):
                    raise ValueError("session")
                if (
                    conn.scalar(
                        sa.text(
                            "select count(*) from studio_member where name='admin' and active"
                        )
                    )
                    != 1
                ):
                    raise ValueError("admin")
                print("Isolated restore verified", len(TABLES), "tables")
        finally:
            db.dispose()


def backup():
    url = sa.engine.make_url(
        dotenv_values(".env", encoding="utf-8-sig", interpolate=False)["STUDIO_DB"]
    )
    if (
        url.host not in (HOST, HOST.replace(".c-5.", "-pooler.c-5."))
        or url.database != "neondb"
    ):
        raise ValueError("Unexpected database")
    flags = [
        "--format=custom",
        "--no-acl",
        "--no-owner",
        "--exclude-table-data=public.studio_session",
        *["--table=public." + t for t in sorted(TABLES)],
    ]
    raw = pg("pg_dump", url.set(host=HOST), flags)
    if not raw.startswith(b"PGDMP"):
        raise ValueError("Invalid dump")
    path = Path("private/backups") / datetime.now(UTC).strftime(
        "neon-%Y%m%dT%H%M%SZ.dpapi"
    )
    path.parent.mkdir(exist_ok=True)
    data = protect(raw)
    with path.open("xb") as f:
        f.write(data)
    path.with_suffix(".sha256").write_text(hashlib.sha256(data).hexdigest())
    print(path)
    return path


if __name__ == "__main__":
    try:
        verify(Path(sys.argv[1]) if len(sys.argv) > 1 else backup())
    except subprocess.CalledProcessError as e:
        print(
            "Backup error",
            Path(e.cmd[0]).name,
            [
                x
                for x in (
                    "timeout",
                    "permission denied",
                    "connection failed",
                    "could not translate",
                    "unsupported",
                    "version mismatch",
                    "does not exist",
                    "invalid",
                    "pooler",
                )
                if x in e.stderr.decode(errors="ignore")
            ],
        )
        sys.exit(1)
