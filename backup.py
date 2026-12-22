"""Create a consistent SQLite backup and verify a restore into memory."""

import hashlib
import os
import sqlite3
from contextlib import closing
from datetime import datetime
from pathlib import Path

if os.getenv("STUDIO_DB"):
    raise SystemExit("This backup only supports the default SQLite database")
path = Path("private/backups") / datetime.now().strftime("%Y%m%d-%H%M%S-%f.sqlite")
path.parent.mkdir(parents=True, exist_ok=True)
with (
    closing(sqlite3.connect("file:private/team.sqlite?mode=ro", uri=True)) as src,
    closing(sqlite3.connect(path)) as dest,
):
    src.backup(dest)
    with closing(sqlite3.connect(":memory:")) as restored:
        dest.backup(restored)
        if restored.execute("pragma integrity_check").fetchone() != ("ok",):
            raise RuntimeError("Restore integrity check failed")
        print(
            "Restored revision count",
            restored.execute("select count(*) from revision").fetchone()[0],
        )
with path.open("rb") as stream:
    path.with_suffix(".sha256").write_text(
        hashlib.file_digest(stream, "sha256").hexdigest() + "  " + path.name
    )
print(path)
