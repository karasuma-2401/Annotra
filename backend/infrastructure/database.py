from sqlalchemy import create_engine
from sqlalchemy.engine import make_url


def studio_engine(value):
    url = make_url(value)
    if url.get_backend_name() == "sqlite":
        return create_engine(url)
    if url.get_backend_name() != "postgresql":
        raise ValueError("Use SQLite or PostgreSQL")
    url = url.set(drivername="postgresql+psycopg")
    if url.host not in ("localhost", "127.0.0.1", "::1") and url.query.get(
        "sslmode"
    ) not in ("require", "verify-ca", "verify-full"):
        raise ValueError("Remote PostgreSQL requires TLS")
    return create_engine(
        url,
        pool_size=3,
        max_overflow=2,
        pool_pre_ping=True,
        connect_args={"prepare_threshold": None, "connect_timeout": 10},
        hide_parameters=True,
    )
