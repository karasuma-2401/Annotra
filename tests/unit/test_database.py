import unittest

from backend.infrastructure.database import studio_engine


class Postgres(unittest.TestCase):
    def test_offline(self):
        with self.assertRaises(ValueError):
            studio_engine("postgresql://sample.invalid/studio?sslmode=disable")
        engine = studio_engine("postgresql://sample.invalid/studio?sslmode=require")
        self.assertEqual(engine.dialect.driver, "psycopg")
        engine.dispose()
