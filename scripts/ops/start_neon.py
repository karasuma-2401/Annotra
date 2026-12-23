"""Loopback pilot with Neon metadata and local sample images."""

import os
from pathlib import Path

import uvicorn
from dotenv import dotenv_values

from scripts.ops.check_access import neon


def main():
    db = dotenv_values(
        Path(__file__).resolve().parents[2] / ".env",
        encoding="utf-8-sig",
        interpolate=False,
    )["STUDIO_DB"]
    if not neon(db):
        raise RuntimeError("Neon unavailable")
    os.environ.update(
        STUDIO_MODE="local",
        STUDIO_DB=db,
        STUDIO_MANIFEST="private/fixture/manifest.json",
    )
    from backend.server import app

    uvicorn.run(app, host="127.0.0.1", port=8766, proxy_headers=False, access_log=False)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001 - suppress connection details
        raise SystemExit(type(exc).__name__) from None
