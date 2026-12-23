"""Operator-only pilot commands, never part of the web API."""

import argparse
import os
from getpass import getpass
from pathlib import Path

from backend.api.team import accounts, meta, ph
from backend.infrastructure.database import studio_engine
from backend.infrastructure.storage import Bucket


def create_admin(db):
    if db.dialect.name != "postgresql":
        raise ValueError("Expected PostgreSQL")
    for _ in range(5):
        password = getpass("New admin password (12-128 characters, hidden): ")
        if not 12 <= len(password) <= 128:
            print("Password must contain 12 to 128 characters. Try again.")
            continue
        if password != getpass("Repeat password (hidden): "):
            print("Passwords do not match. Try again.")
            continue
        break
    else:
        raise ValueError("Retry limit reached")
    meta.create_all(db)
    with db.begin() as conn:
        conn.execute(
            accounts.insert().values(
                name="admin", role="admin", active=True, password=ph.hash(password)
            )
        )


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    commands = cli.add_subparsers(required=True, dest="action")
    commands.add_parser("admin")
    upload = commands.add_parser("upload")
    upload.add_argument("manifest", type=Path)
    upload.add_argument("--approved-pilot", action="store_true", required=True)
    args = cli.parse_args()
    if args.action == "admin":
        create_admin(studio_engine(os.environ["STUDIO_DB"]))
    else:
        print("STUDIO_PROJECT=" + Bucket().publish(args.manifest))
