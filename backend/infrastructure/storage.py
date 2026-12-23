"""Content-addressed private pilot storage. No public object URLs."""

import json
import os
import re
from contextlib import closing

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from sqlalchemy.engine import make_url

from backend.domain.model import digest, load_project, parse_manifest

LIMIT = 32 * 1024 * 1024


def cloud_config():
    if os.getenv("STUDIO_MODE", "local") == "local":
        return None
    host = os.getenv("STUDIO_HOST") or os.environ["RENDER_EXTERNAL_HOSTNAME"]
    db = make_url(os.environ["STUDIO_DB"])
    if (
        os.environ["STUDIO_MODE"] != "cloud"
        or not re.fullmatch(r"[a-z0-9-]+(?:[.][a-z0-9-]+)+", host)
        or db.get_backend_name() != "postgresql"
        or not db.host
        or db.query.get("sslmode") not in ("require", "verify-full")
        or not re.fullmatch("[a-f0-9]{64}", os.environ["STUDIO_PROJECT"])
    ):
        raise ValueError("Invalid cloud configuration")
    return host


class Bucket:
    def __init__(self):
        account = os.environ["R2_ACCOUNT_ID"]
        if not re.fullmatch("[a-f0-9]{32}", account):
            raise ValueError("Invalid R2 account")
        self.name = os.environ["R2_BUCKET"]
        self.client = boto3.client(
            "s3",
            region_name="auto",
            endpoint_url=f"https://{account}.r2.cloudflarestorage.com",
            aws_access_key_id=os.environ["R2_ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["R2_SECRET_ACCESS_KEY"],
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                connect_timeout=4,
                read_timeout=12,
                retries={"total_max_attempts": 2},
                request_checksum_calculation="when_required",
            ),
        )

    def read(self, key, sha):
        try:
            response = self.client.get_object(Bucket=self.name, Key=key)
            with closing(response["Body"]) as stream:
                data = stream.read(LIMIT + 1)
        except (ClientError, BotoCoreError, OSError):
            raise HTTPException(503, "Kho lưu trữ tạm thời không khả dụng") from None
        if len(data) > LIMIT or digest(data) != sha:
            raise HTTPException(502, "Dữ liệu không toàn vẹn")
        return data

    def project(self, sha):
        return parse_manifest(self.read("projects/" + sha, sha))

    def image(self, sha):
        return self.read("images/" + sha, sha)

    def publish(self, path):
        _, items = load_project(path)
        data = json.dumps(list(items.values()), sort_keys=True).encode()
        parse_manifest(data)
        if len(data) > LIMIT:
            raise ValueError("Manifest too large")
        for item in items.values():
            for info in item["images"].values():
                payload = (path.parent / info["file"]).read_bytes()
                if digest(payload) != info["sha256"] or len(payload) > LIMIT:
                    raise ValueError("Invalid image")
                self.client.put_object(
                    Bucket=self.name, Key="images/" + digest(payload), Body=payload
                )
        self.client.put_object(
            Bucket=self.name, Key="projects/" + digest(data), Body=data
        )
        return digest(data)
