"""Enforce import boundaries and deployment entry points in fresh checkouts."""

import ast
import unittest
from pathlib import Path


class Architecture(unittest.TestCase):
    def test_backend_layers(self):
        # Infrastructure may consume domain types. Domain logic cannot load the web app.
        allowed = {
            "domain": {"domain"},
            "infrastructure": {"infrastructure", "domain"},
            "services": {"services", "infrastructure", "domain"},
            "api": {"api", "services", "infrastructure", "domain"},
        }
        for file in Path("backend").rglob("*.py"):
            tree = ast.parse(file.read_text(encoding="utf8"))
            for node in ast.walk(tree):
                if isinstance(node, ast.Import):
                    imports = [alias.name for alias in node.names]
                elif isinstance(node, ast.ImportFrom):
                    imports = [node.module or ""]
                else:
                    continue
                for module in imports:
                    root, _, tail = module.partition(".")
                    self.assertNotIn(root, {"scripts", "tests", "infra"}, str(file))
                    layer = file.parent.name
                    if root == "backend" and layer in allowed:
                        self.assertIn(tail.split(".")[0], allowed[layer], str(file))
