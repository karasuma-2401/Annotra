"""Initialize an empty Studio database or create its first operator."""

import os
import sys
from pathlib import Path

import sqlalchemy as sa
from dotenv import dotenv_values

from backend.api.team import accounts, meta
from backend.infrastructure.database import studio_engine
from backend.services.projects import meta as project_meta
from scripts.data.pilot import create_admin
from scripts.ops.check_access import neon


def run():
    value = dotenv_values(
        Path(__file__).resolve().parents[2] / ".env",
        encoding="utf-8-sig",
        interpolate=False,
    )["STUDIO_DB"]
    if not neon(value):
        raise RuntimeError("Connection failed")
    db = studio_engine(value)
    try:
        tables = set(sa.inspect(db).get_table_names(schema="public"))
        required = set(meta.tables) | set(project_meta.tables) | {"revision"}
        if tables and tables != required:
            raise RuntimeError("Unexpected schema")
        if sys.argv[1:] == ["init"]:
            os.environ.update(
                STUDIO_MODE="local",
                STUDIO_DB=value,
                STUDIO_MANIFEST="private/fixture/manifest.json",
            )
            from backend import server

            server.db.dispose()
            if set(sa.inspect(db).get_table_names(schema="public")) != required:
                raise RuntimeError("Schema mismatch")
            print(f"Neon schema OK: {len(required)} tables")
        elif sys.argv[1:] == ["admin"] and sys.stdin.isatty() and tables == required:
            with db.connect() as conn:
                if conn.scalar(
                    sa.select(accounts.c.name).where(accounts.c.name == "admin")
                ):
                    print("Admin already exists. No changes.")
                    return
            create_admin(db)
            print("Admin created.")
        else:
            raise ValueError("Choose init or admin")
    finally:
        db.dispose()


if __name__ == "__main__":
    try:
        run()
    except Exception as exc:  # noqa: BLE001 - hide credential-bearing diagnostics
        print("Setup failed", type(exc).__name__)
        if isinstance(exc, sa.exc.IntegrityError):
            print("Account conflict. Run again to verify admin status.")
        elif (
            isinstance(exc, (sa.exc.OperationalError, OSError))
            or type(exc).__name__ == "OperationalError"
        ):
            print("Neon connection interrupted. Check network and retry.")
        elif isinstance(exc, ValueError):
            print("Check password retries, terminal and database configuration.")
        elif isinstance(exc, RuntimeError):
            print("Check Neon connectivity and Studio schema.")
        sys.exit(1)
