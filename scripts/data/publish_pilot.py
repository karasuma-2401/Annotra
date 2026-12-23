"""Operator-only, content-verified private pilot publication."""

import os
from pathlib import Path

from botocore.exceptions import ClientError
from dotenv import dotenv_values

from backend.domain.model import load_project
from backend.infrastructure.storage import Bucket
from scripts.ops.check_access import ACCOUNT, r2_dns


def publish(path):
    settings = dotenv_values(".env", encoding="utf-8-sig", interpolate=False)
    writer = dotenv_values(".env.upload", encoding="utf-8-sig", interpolate=False)
    if (
        settings.get("R2_ACCOUNT_ID") != ACCOUNT
        or settings.get("R2_BUCKET") != "rescuepair-images"
    ):
        raise SystemExit("Unexpected R2 destination")
    keys = ("R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")
    if not any(writer.get(k) for k in keys):
        writer = settings
    if not all(writer.get(k) and settings.get(k) for k in keys):
        raise SystemExit("Incomplete R2 credentials")
    _, items = load_project(path)
    if len(items) != 12:
        raise SystemExit("Unexpected pilot size")
    for k in (*keys, "R2_ACCOUNT_ID", "R2_BUCKET"):
        os.environ[k] = settings[k]
    reader = Bucket()
    for k in keys:
        os.environ[k] = writer[k]
    uploader = Bucket()
    with r2_dns():
        sha = uploader.publish(path)
        _, remote = reader.project(sha)
        if remote.keys() != items.keys():
            raise ValueError("Unexpected pilot manifest")
        hashes = {
            i["sha256"] for item in remote.values() for i in item["images"].values()
        }
        for h in hashes:
            reader.image(h)
        Path("private/project-id.txt").write_text(sha)
        print(
            "Verified pairs",
            len(remote),
            "unique images",
            len(hashes),
            "STUDIO_PROJECT",
            sha,
        )


if __name__ == "__main__":
    try:
        publish(Path("private/fixture/manifest.json"))
    except ClientError as exc:
        raise SystemExit(exc.response["Error"]["Code"]) from None
    except Exception as exc:  # noqa: BLE001 - suppress provider diagnostics
        raise SystemExit(type(exc).__name__) from None
