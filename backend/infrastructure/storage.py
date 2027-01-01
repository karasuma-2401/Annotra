"""Content-addressed private pilot storage. No public object URLs."""

import io
import json
import os
import re
import threading
from collections import OrderedDict
from contextlib import closing
from pathlib import Path

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import HTTPException
from PIL import Image, UnidentifiedImageError
from sqlalchemy.engine import make_url

from backend.domain.model import digest, load_project, parse_manifest

LIMIT = 32 * 1024 * 1024
IMAGE_CACHE_BYTES = 48 * 1024 * 1024


def verify_image_bytes(data: bytes) -> tuple[str, list[int]]:
    if not data or len(data) > LIMIT:
        raise ValueError("Image empty or exceeds 32 MB limit")
    try:
        with Image.open(io.BytesIO(data)) as im:
            if im.format not in ("JPEG", "PNG", "WEBP"):
                raise ValueError("Unsupported image format (use PNG, JPEG, or WEBP)")
            size = [int(im.size[0]), int(im.size[1])]
            im.verify()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("Invalid or corrupted image") from exc
    return digest(data), size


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
    def __init__(self, cache_limit: int = IMAGE_CACHE_BYTES):
        account = os.environ["R2_ACCOUNT_ID"]
        if not re.fullmatch("[a-f0-9]{32}", account):
            raise ValueError("Invalid R2 account")
        self.name = os.environ["R2_BUCKET"]
        self._image_cache: OrderedDict[str, bytes] = OrderedDict()
        self._cache_bytes = 0
        self._cache_limit = max(0, cache_limit)
        self._cache_lock = threading.Lock()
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
        cache = getattr(self, "_image_cache", None)
        lock = getattr(self, "_cache_lock", None)
        limit = getattr(self, "_cache_limit", 0)
        if cache is not None and lock is not None and limit > 0:
            with lock:
                hit = cache.get(sha)
                if hit is not None:
                    cache.move_to_end(sha)
                    return hit
        data = self.read("images/" + sha, sha)
        if cache is not None and lock is not None and 0 < len(data) <= limit:
            with lock:
                existing = cache.pop(sha, None)
                if existing is not None:
                    self._cache_bytes -= len(existing)
                cache[sha] = data
                self._cache_bytes += len(data)
                while self._cache_bytes > limit and cache:
                    _, evicted = cache.popitem(last=False)
                    self._cache_bytes -= len(evicted)
        return data

    def put_image(self, data: bytes) -> tuple[str, list[int]]:
        sha, size = verify_image_bytes(data)
        try:
            self.client.put_object(Bucket=self.name, Key="images/" + sha, Body=data)
        except (ClientError, BotoCoreError, OSError):
            raise HTTPException(503, "Kho lưu trữ tạm thời không khả dụng") from None
        cache = getattr(self, "_image_cache", None)
        lock = getattr(self, "_cache_lock", None)
        limit = getattr(self, "_cache_limit", 0)
        if cache is not None and lock is not None and 0 < len(data) <= limit:
            with lock:
                existing = cache.pop(sha, None)
                if existing is not None:
                    self._cache_bytes -= len(existing)
                cache[sha] = data
                self._cache_bytes += len(data)
                while self._cache_bytes > limit and cache:
                    _, evicted = cache.popitem(last=False)
                    self._cache_bytes -= len(evicted)
        return sha, size

    def delete_image(self, sha: str) -> bool:
        if not re.fullmatch(r"[a-f0-9]{64}", sha):
            return False
        cache = getattr(self, "_image_cache", None)
        lock = getattr(self, "_cache_lock", None)
        if cache is not None and lock is not None:
            with lock:
                existing = cache.pop(sha, None)
                if existing is not None:
                    self._cache_bytes -= len(existing)
        try:
            self.client.delete_object(Bucket=self.name, Key="images/" + sha)
            return True
        except (ClientError, BotoCoreError, OSError):
            return False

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


class LocalImageStore:
    """Content-addressed local disk store for self-hosted / local mode."""

    def __init__(self, root: Path, cache_limit: int = IMAGE_CACHE_BYTES):
        self.root = root
        self.images_dir = root / "images"
        self.images_dir.mkdir(parents=True, exist_ok=True)
        self._image_cache: OrderedDict[str, bytes] = OrderedDict()
        self._cache_bytes = 0
        self._cache_limit = max(0, cache_limit)
        self._cache_lock = threading.Lock()

    def put_image(self, data: bytes) -> tuple[str, list[int]]:
        sha, size = verify_image_bytes(data)
        target = self.images_dir / sha
        if not target.exists():
            tmp = self.images_dir / (sha + ".tmp")
            tmp.write_bytes(data)
            tmp.replace(target)
        if self._cache_limit > 0 and len(data) <= self._cache_limit:
            with self._cache_lock:
                existing = self._image_cache.pop(sha, None)
                if existing is not None:
                    self._cache_bytes -= len(existing)
                self._image_cache[sha] = data
                self._cache_bytes += len(data)
                while self._cache_bytes > self._cache_limit and self._image_cache:
                    _, evicted = self._image_cache.popitem(last=False)
                    self._cache_bytes -= len(evicted)
        return sha, size

    def image(self, sha: str) -> bytes:
        if not re.fullmatch(r"[a-f0-9]{64}", sha):
            raise HTTPException(400, "Invalid image hash")
        with self._cache_lock:
            hit = self._image_cache.get(sha)
            if hit is not None:
                self._image_cache.move_to_end(sha)
                return hit
        target = self.images_dir / sha
        if not target.exists():
            raise HTTPException(404, "Không tìm thấy ảnh")
        data = target.read_bytes()
        if digest(data) != sha:
            raise HTTPException(502, "Dữ liệu không toàn vẹn")
        if self._cache_limit > 0 and len(data) <= self._cache_limit:
            with self._cache_lock:
                self._image_cache[sha] = data
                self._cache_bytes += len(data)
                while self._cache_bytes > self._cache_limit and self._image_cache:
                    _, evicted = self._image_cache.popitem(last=False)
                    self._cache_bytes -= len(evicted)
        return data

    def delete_image(self, sha: str) -> bool:
        if not re.fullmatch(r"[a-f0-9]{64}", sha):
            return False
        with self._cache_lock:
            existing = self._image_cache.pop(sha, None)
            if existing is not None:
                self._cache_bytes -= len(existing)
        target = self.images_dir / sha
        try:
            target.unlink(missing_ok=True)
            return True
        except OSError:
            return False
