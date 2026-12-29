"""1.0 storage, migration, measurements and release checks."""

import contextlib
import json
from pathlib import Path
import sqlite3
import struct
import sys
import tempfile
import unittest
from unittest.mock import patch
import zlib

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "engine"), str(ROOT / "tools")]
import app, composite, metrics, migrate


def chunk(typ, data):
    return (
        struct.pack(">I", len(data))
        + typ
        + data
        + struct.pack(">I", zlib.crc32(typ + data))
    )


def png(w=3, h=2, raw=None):
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
        + chunk(
            b"IDAT",
            zlib.compress(
                raw if raw is not None else (b"\x00" + bytes([130, 1, 2, 0]) * w) * h
            ),
        )
        + chunk(b"IEND", b"")
    )


class Release(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name) / "原版 0.5" / "data"
        self.root = Path(tmp.name) / "新版本"
        self.root.mkdir()
        self.enterContext(patch.object(app, "BASE", self.base))
        self.enterContext(patch.object(app, "MODELS", self.base / "models"))
        app.prepare()

    def test_gallery_connection_closes_after_commit_and_rollback(self):
        with app.db() as saved:
            saved.execute("INSERT INTO art VALUES ('saved.png', '{}')")
        with self.assertRaises(sqlite3.ProgrammingError):
            saved.execute("SELECT 1")
        with self.assertRaisesRegex(ValueError, "abort"):
            with app.db() as aborted:
                aborted.execute("INSERT INTO art VALUES ('aborted.png', '{}')")
                raise ValueError("abort")
        with self.assertRaises(sqlite3.ProgrammingError):
            aborted.execute("SELECT 1")
        with app.db() as check:
            self.assertEqual(check.execute("SELECT file FROM art").fetchall(), [("saved.png",)])

    def test_mix_store_and_favorite(self):
        first = composite.save(png(), self.base / "output", app.db)
        second = composite.save(png(), self.base / "output", app.db)
        self.assertNotEqual(first["file"], second["file"])
        self.assertEqual((self.base / "output" / first["file"]).read_bytes(), png())
        self.assertTrue(app.star(first["file"]))
        self.assertTrue(app.gallery()[1]["star"])
        self.assertEqual(app.gallery()[0]["shape"], [3, 2])
        self.assertRegex(second["file"], app.ARTNAME)

    def test_wide_composite(self):
        self.assertEqual(composite.inspect_png(png(5001, 1)), [5001, 1])

    def test_invalid_mix_never_saved(self):
        for bad in (
            png()[:-1],
            png() + b"extra",
            png(raw=b""),
            png(raw=bytes(1000)),
            png(raw=b"\x05" + bytes(25)),
            png(16385, 1),
            png(0, 1),
            png()[:11] + b"\x00" + png()[12:],
        ):
            with self.assertRaises(ValueError):
                composite.save(bad, self.base / "output", app.db)
        self.assertEqual(list((self.base / "output").iterdir()), [])

    def test_no_orphan_on_db_failure(self):
        def fail():
            raise sqlite3.OperationalError("disk")

        with self.assertRaises(sqlite3.Error):
            composite.save(png(), self.base / "output", fail)
        self.assertEqual(list((self.base / "output").iterdir()), [])

    def test_measure_without_content(self):
        m = metrics.Meter(
            lambda: dict(gpu="test", vram=200, vfree=80, ram=500, free=200),
            dict(key="anime", mask="secret", prompt="secret", layers=["secret"]),
        )
        m.sample()
        m.machine = lambda: dict(gpu="test", vram=200, vfree=90, ram=500, free=120)
        m.sample()
        for i in range(12):
            m.store(app.db, "cancelled", i, True)
        with app.db() as c:
            items = metrics.recent(c)
        self.assertEqual(len(items), 10)
        self.assertEqual(items[0]["vramPeak"], 120)
        self.assertEqual(items[0]["ramPeak"], 380)
        self.assertEqual(items[0]["completed"], 11)
        self.assertNotIn("secret", json.dumps(items))

    def test_migrate_twice(self):
        art = composite.save(png(), self.base / "output", app.db)
        app.star(art["file"])
        with app.db() as c:
            app.presets.add(
                c,
                dict(
                    name="冬日",
                    recipe=dict(key="anime", shape=[512, 512], draft="snow"),
                ),
            )
        for f in (
            "session.txt",
            "input/tmp.png",
            "theme.dark",
            "mode.pro",
            "window/profile",
            "downloads/demo.part",
            "models/loras/my.info",
            "runtime/ComfyUI_windows_portable/example",
        ):
            p = self.base / f
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text("x")
        migrate.migrate(self.base.parent, self.root)
        dest = self.root / "data"
        self.assertFalse(
            (dest / "session.txt").exists()
            or (dest / "window").exists()
            or (dest / "input").exists()
        )
        for f in (
            "mode.pro",
            "theme.dark",
            "downloads/demo.part",
            "models/loras/my.info",
            "runtime/ComfyUI_windows_portable/example",
            "output/" + art["file"],
        ):
            self.assertEqual((dest / f).read_bytes(), (self.base / f).read_bytes())
        with contextlib.closing(sqlite3.connect(dest / "gallery.db")) as c:
            self.assertEqual(app.presets.list_all(c)[0]["name"], "冬日")
            self.assertTrue(
                json.loads(c.execute("select info from art").fetchone()[0])["star"]
            )
        with self.assertRaises(ValueError):
            migrate.migrate(self.base, self.root)

    def test_invalid_old_install(self):
        (self.base / "gallery.db").write_bytes(b"not a database")
        with self.assertRaises(sqlite3.DatabaseError):
            migrate.migrate(self.base, self.root)
        self.assertFalse((self.root / "data").exists())

    def test_interrupted_migration(self):
        with patch.object(migrate.shutil, "copy2", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                migrate.migrate(self.base, self.root)
        self.assertFalse(list(self.root.iterdir()))
        self.assertTrue((self.base / "gallery.db").is_file())

    def test_bad_nodes_prevent_start(self):
        with (
            patch.object(app, "check_report", {"missing": {"fast": ["LoadImage"]}}),
            patch.object(app, "job", {"state": "idle"}),
        ):
            with self.assertRaisesRegex(ValueError, "节点"):
                app.begin(dict(key="fast", action="run"))

    def test_version(self):
        self.assertEqual(
            json.loads((ROOT / "package.json").read_text())["version"], "2.0.5"
        )
        self.assertIn("2,0,5,0", (ROOT / "tools/launcher.rc").read_text())
