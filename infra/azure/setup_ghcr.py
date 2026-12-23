"""Local, interactive GHCR setup. Never display credential values."""

import os
import subprocess
import sys
import webbrowser
from getpass import getpass
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx


def identify(token, scope):
    if (
        not token.isascii()
        or not token.isalnum()
        and not token.replace("_", "").isalnum()
    ):
        raise ValueError("format")
    response = httpx.get(
        "https://api.github.com/user",
        headers={"Authorization": "Bearer " + token},
        timeout=15,
    )
    response.raise_for_status()
    scopes = {
        s.strip()
        for s in response.headers.get("x-oauth-scopes", "").split(",")
        if s.strip()
    }
    if scope not in scopes or not scopes <= {scope, "read:packages"}:
        raise ValueError("scope")
    return response.json()["login"]


def prompt(scope):
    url = "https://github.com/settings/tokens/new?scopes=" + scope
    print(
        "Opening GitHub. Name: annotra-"
        + scope.split(":")[0]
        + " | Expiration: 90 days"
    )
    print(url)
    webbrowser.open(url)
    for _ in range(3):
        token = getpass("Paste " + scope + " token here (hidden), then Enter: ").strip()
        if not token:
            raise SystemExit("Cancelled")
        try:
            return identify(token, scope), token
        except (ValueError, httpx.HTTPStatusError):
            print("Check the classic token and scope. No repo or delete permissions.")
    raise SystemExit("Stopped after 3 attempts.")


def main():
    if not sys.stdin.isatty():
        raise SystemExit("Interactive terminal required")
    dest = Path(__file__).resolve().parents[2] / ".env.aca"
    if dest.exists() and dest.stat().st_size > 40:
        raise SystemExit("Existing configuration preserved. Check .env.aca.")
    login, push = prompt("write:packages")
    user, pull = prompt("read:packages")
    if login != user:
        raise SystemExit("Use the same GitHub account for both tokens.")
    subprocess.run(
        ["docker.exe", "login", "ghcr.io", "-u", login, "--password-stdin"],
        input=push + "\n",
        text=True,
        capture_output=True,
        timeout=60,
        check=True,
    )
    with NamedTemporaryFile(
        "w", dir=dest.parent, prefix=".env.aca.", delete=False
    ) as tmp:
        tmp.write(f"GHCR_USER={user}\nGHCR_READ_TOKEN={pull}\n")
    os.replace(tmp.name, dest)
    print("GHCR login OK. Azure pull configuration saved.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001 - avoid exposing credentials
        raise SystemExit("Setup failed: " + type(exc).__name__) from None
