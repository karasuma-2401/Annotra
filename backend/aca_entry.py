import ipaddress

from backend.server import app as studio


async def app(scope, receive, send):
    if scope["type"] == "http":
        headers = dict(scope["headers"])
        if headers.get(b"x-forwarded-proto") == b"https":
            scope = dict(scope, scheme="https")
        last = headers.get(b"x-forwarded-for", b"").split(b",")[-1].strip()
        try:
            ip = ipaddress.ip_address(last.decode("ascii"))
        except ValueError:
            pass
        else:
            scope = dict(scope, client=(str(ip), 0))
    await studio(scope, receive, send)
