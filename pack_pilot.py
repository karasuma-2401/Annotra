import hashlib
import tarfile
from pathlib import Path

old = Path("private/release-vercel.tar.gz")
assert (
    hashlib.sha256(old.read_bytes()).hexdigest()
    == "ab69bb1047681f6ca672b55ae8e2861a1d6c79efc807e6b3ee723c587ed98035"
)
new = Path("private/studio-pilot-v03.tar.gz")
names = [
    "team.py",
    "operations.py",
    "server.py",
    "model.py",
    "database.py",
    "storage.py",
]
with tarfile.open(old) as base, tarfile.open(new, "w:gz", compresslevel=5) as tar:
    for f in base:
        if f.name.split("/")[0] == "site-packages":
            tar.addfile(f, base.extractfile(f) if f.isfile() else None)
    for n in names:
        tar.add(n, arcname=n)
    for p in Path("dist").rglob("*"):
        if p.is_file():
            assert p.suffix in [".html", ".woff2", ".js", ".css"]
            tar.add(p, arcname=p.as_posix())
with tarfile.open(new) as tar:
    assert all(tar.extractfile(f).read() == Path(f).read_bytes() for f in names)
    assert all(".env" not in x.name and (x.isfile() or x.isdir()) for x in tar)
print(hashlib.sha256(new.read_bytes()).hexdigest())
