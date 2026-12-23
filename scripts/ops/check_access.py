from contextlib import contextmanager

from botocore.exceptions import ClientError

"""Read-only checks using the private Studio configuration."""

from pathlib import Path

import boto3
import psycopg
from botocore.config import Config
from dotenv import dotenv_values
from sqlalchemy.engine import make_url

HOST = "ep-cold-bread-bi7wgf75.c-5.ap-southeast-1.aws.neon.tech"
ACCOUNT = "3aea831f4ebfcd08f76793befd04c85e"


def neon(value):
    url = make_url(value.strip())
    if (
        url.host not in (HOST, HOST.replace(".c-5.", "-pooler.c-5."))
        or url.database != "neondb"
        or not url.password
    ):
        raise ValueError("Unexpected database")
    with psycopg.connect(
        host=url.host,
        dbname=url.database,
        user=url.username,
        password=url.password,
        sslmode="require",
        channel_binding="require",
        connect_timeout=10,
    ) as conn:
        conn.read_only = True
        return conn.execute("SELECT 1").fetchone() == (1,)


def bucket(key, secret, account, name):
    if account != ACCOUNT or name != "rescuepair-images":
        raise ValueError("Unexpected R2 destination")
    client = boto3.client(
        "s3",
        region_name="auto",
        endpoint_url=f"https://{ACCOUNT}.r2.cloudflarestorage.com",
        aws_access_key_id=key,
        aws_secret_access_key=secret,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            connect_timeout=5,
            read_timeout=10,
            retries={"total_max_attempts": 2},
        ),
    )
    with r2_dns():
        try:
            result = client.list_objects_v2(Bucket=name, MaxKeys=1)
            print("R2 bucket", "nonempty" if result.get("KeyCount") else "empty")
        except ClientError as exc:
            print("R2 HTTP", exc.response["ResponseMetadata"]["HTTPStatusCode"])
            raise
    return True


@contextmanager
def r2_dns():
    import socket
    from ipaddress import IPv4Address
    from unittest.mock import patch

    import httpx

    host = ACCOUNT + ".r2.cloudflarestorage.com"
    resolve = socket.getaddrinfo
    try:
        resolve(host, 443)
        address = host
    except socket.gaierror:
        print("R2 DNS fallback: Cloudflare HTTPS")
        response = httpx.get(
            "https://cloudflare-dns.com/dns-query",
            params={"name": host, "type": "A"},
            headers={"accept": "application/dns-json"},
            timeout=6,
        )
        answers = response.raise_for_status().json()["Answer"]
        address = next(
            a["data"]
            for a in answers
            if a["type"] == 1 and IPv4Address(a["data"]).is_global
        )

    def lookup(target, *args, **kwargs):
        return resolve(address if target == host else target, *args, **kwargs)

    # Single-process CLI only. Keep the original TLS hostname and S3 signature.
    with patch.object(socket, "getaddrinfo", lookup):
        yield


def check(label, fn, settings, keys):
    missing = [key for key in keys if not settings.get(key)]
    if missing:
        print(label, "missing:", ", ".join(missing))
        return False
    try:
        ok = fn(*(settings[key].strip() for key in keys))
    except Exception as exc:  # noqa: BLE001 - never display secret-bearing errors
        print(label, "FAILED", type(exc).__name__)
        return False
    print(label, "OK" if ok else "FAILED")
    return ok


def main(path):
    values = dotenv_values(path, encoding="utf-8-sig", interpolate=False)
    db = check("Neon", neon, values, ["STUDIO_DB"])
    r2 = check(
        "R2",
        bucket,
        values,
        ["R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_ACCOUNT_ID", "R2_BUCKET"],
    )
    return db and r2


if __name__ == "__main__":
    raise SystemExit(0 if main(Path(__file__).resolve().parents[2] / ".env") else 1)
