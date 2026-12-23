import datetime
import hashlib
import hmac
import os
import shutil
import sys
import tarfile
import tempfile
import urllib.request

E = os.environ
os.setgroups([])
os.setgid(65534)
os.setuid(65534)
os.chdir(tempfile.mkdtemp())
E["HOME"] = os.getcwd()
E["PGSSLCERT"] = os.path.abspath("client.crt")
E["PGSSLKEY"] = os.path.abspath("client.key")
host = E["R2_ACCOUNT_ID"] + ".r2.cloudflarestorage.com"
digest = E["RELEASE_SHA"]
path = "/rescuepair-images/releases/" + digest + ".tar.gz"
now = datetime.datetime.now(datetime.UTC).strftime("%Y%m%dT%H%M%SZ")
scope = now[:8] + "/auto/s3/aws4_request"


def sha(b):
    return hashlib.sha256(b).hexdigest()


headers = {"host": host, "x-amz-content-sha256": sha(b""), "x-amz-date": now}
names = ";".join(headers)
canonical = (
    "GET\n"
    + path
    + "\n\n"
    + "".join(k + ":" + v + "\n" for k, v in headers.items())
    + "\n"
    + names
    + "\n"
    + sha(b"")
)
sign = "AWS4-HMAC-SHA256\n" + now + "\n" + scope + "\n" + sha(canonical.encode())
key = ("AWS4" + E["R2_SECRET_ACCESS_KEY"]).encode()
for part in scope.split("/"):
    key = hmac.digest(key, part.encode(), "sha256")
headers["Authorization"] = (
    "AWS4-HMAC-SHA256 Credential="
    + E["R2_ACCESS_KEY_ID"]
    + "/"
    + scope
    + ", SignedHeaders="
    + names
    + ", Signature="
    + hmac.digest(key, sign.encode(), "sha256").hex()
)
with urllib.request.urlopen(
    urllib.request.Request("https://" + host + path, headers=headers), timeout=90
) as r:
    data = r.read(50000001)
if sha(data) != digest:
    raise SystemExit("Bad release")
with open("bundle", "wb") as f:
    f.write(data)
del data
with tarfile.open("bundle") as f:
    f.extractall(filter="data")
os.unlink("bundle")
E["PYTHONPATH"] = os.path.abspath("site-packages")
with open("aca_entry.py", "w") as f:
    f.write(
        'import ipaddress\nfrom backend.server import app as studio\n\n\nasync def app(scope, receive, send):\n    if scope["type"] == "http":\n        headers = dict(scope["headers"])\n        if headers.get(b"x-forwarded-proto") == b"https":\n            scope = dict(scope, scheme="https")\n        last = headers.get(b"x-forwarded-for", b"").split(b",")[-1].strip()\n        try:\n            ip = ipaddress.ip_address(last.decode("ascii"))\n        except ValueError:\n            pass\n        else:\n            scope = dict(scope, client=(str(ip), 0))\n    await studio(scope, receive, send)\n'
    )
os.execv(
    sys.executable,
    [
        sys.executable,
        "-m",
        "uvicorn",
        "aca_entry:app",
        "--host",
        "0.0.0.0",
        "--port",
        "8000",
        "--no-proxy-headers",
        "--no-access-log",
    ],
)
