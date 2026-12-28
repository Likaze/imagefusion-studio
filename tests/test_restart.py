"""Exercise upgrades and true process restarts without touching local user data."""

import json
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from contextlib import contextmanager
from urllib.request import ProxyHandler, Request, build_opener

ROOT = Path(__file__).resolve().parents[1]


@contextmanager
def service(cwd):
    p = subprocess.Popen(
        [sys.executable, "-I", "-B", "-X", "utf8", "engine/app.py", "--headless"],
        cwd=cwd,
        stdout=subprocess.PIPE,
        encoding="utf-8",
    )
    try:
        home, key = p.stdout.readline().strip().split("#")
        if not home.startswith("http://127.0.0.1:"):
            raise AssertionError("unexpected host")
        local = build_opener(ProxyHandler({}))

        def call(route, body=None):
            raw = json.dumps(body).encode() if body is not None else None
            req = Request(home + route, data=raw, headers={"X-Mica": key})
            with local.open(req, timeout=15) as response:
                return json.load(response)

        yield call
        call("quit", {})
        if p.wait(timeout=8) != 0:
            raise AssertionError("unexpected service exit")
    finally:
        if p.poll() is None:
            p.kill()
            p.wait()
        p.stdout.close()


class Restart(unittest.TestCase):
    def test_preserve_art_and_recipe_when_moving_the_folder(self):
        with tempfile.TemporaryDirectory() as tmp:
            cwd = Path(tmp, "Mica 开发测试")
            shutil.copytree(
                ROOT / "engine",
                cwd / "engine",
                ignore=shutil.ignore_patterns("__pycache__"),
            )
            data = cwd / "data"
            (data / "output").mkdir(parents=True)
            prior = "Mica_00001_.png"
            raw = (ROOT / "ui/before.png").read_bytes()
            (data / "output" / prior).write_bytes(raw)
            # The schema used before named recipes.
            conn = sqlite3.connect(data / "gallery.db")
            with conn:
                conn.execute("CREATE TABLE art(file TEXT PRIMARY KEY,info TEXT)")
                conn.execute(
                    "INSERT INTO art VALUES(?,?)",
                    (prior, json.dumps(dict(key="fast", star=True, scale=2))),
                )
            conn.close()
            with service(cwd) as call:
                state = call("state")
                self.assertTrue(state["gallery"][0]["star"])
                self.assertFalse(state["pro"])
                self.assertFalse(call("presets"))
                self.assertTrue(call("mode", {"pro": True})["pro"])
                saved = call(
                    "save-preset",
                    dict(
                        name="林间微光",
                        recipe={
                            "draft": "a forest path",
                            "key": "anime",
                            "shape": [512, 512],
                            "tuning": {"steps": 9},
                            "seed": 4711,
                            "style": 5,
                        },
                    ),
                )
            moved = cwd.with_name("移动后 Mica")
            cwd.rename(moved)
            with service(moved) as call:
                self.assertTrue(call("state")["pro"])
                self.assertEqual(call("presets"), [saved])
                self.assertFalse(call("mode", {"pro": False})["pro"])
                call("remove-preset", {"name": saved["name"], "id": saved["id"]})
            with service(moved) as call:
                self.assertFalse(call("state")["pro"])
                self.assertFalse(call("presets"))
                self.assertTrue(call("state")["gallery"][0]["star"])
                self.assertEqual(call("job")["state"], "idle")
            self.assertEqual((moved / "data/output" / prior).read_bytes(), raw)
            self.assertFalse(
                [f for f in (moved / "data/models").rglob("*") if f.is_file()]
            )
