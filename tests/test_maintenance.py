import hashlib
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import install, maintenance


class Maintenance(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        base = Path(folder.name).resolve()
        self.base = base
        self.src = base / "old" / "models" / "test.bin"
        self.src.parent.mkdir(parents=True)
        self.src.write_bytes(b"good")
        self.dst = base / "models" / "test.bin"
        self.dst.parent.mkdir()
        item = dict(file="test.bin", size=4, sha256=hashlib.sha256(b"good").hexdigest())
        portable = base / "runtime" / "ComfyUI_windows_portable"
        self.enterContext(
            patch.multiple(
                install,
                BASE=base,
                MODELS=self.dst.parent,
                CACHE=base / "downloads",
                PORTABLE=portable,
                PY=portable / "py.exe",
                COMFY=portable / "main.py",
                ALL_PACKS={"fast": {"files": [item]}},
            )
        )
        self.enterContext(patch.object(install, "room"))

    def check(self, op, tick=lambda *_: None, **kwargs):
        return maintenance.maintain(
            dict(key="fast", op=op, path=str(self.src.parent.parent)) | kwargs, tick
        )

    def test_copy_and_skip(self):
        part = self.dst.with_suffix(".bin.part")
        part.write_bytes(b"a")
        self.assertEqual(self.check("reuse")["rows"][0]["state"], "imported")
        self.assertEqual(self.src.read_bytes(), self.dst.read_bytes())
        self.assertEqual(self.check("reuse")["rows"][0]["state"], "valid")
        self.assertEqual(part.read_bytes(), b"a")

    def test_mismatch_and_repair(self):
        self.src.write_bytes(b"oops")
        self.assertEqual(self.check("reuse")["rows"][0]["state"], "mismatch")
        self.assertFalse(self.dst.exists())
        self.dst.write_bytes(b"keep")
        self.assertEqual(self.check("audit")["rows"][0]["state"], "broken")
        with self.assertRaises(ValueError):
            self.check("repair")
        backup = self.check("repair", confirm=True)["backup"]
        self.assertEqual((self.base / backup / "models/test.bin").read_bytes(), b"keep")
        self.assertFalse(self.dst.exists())

    def test_cancel_and_collision(self):
        def cancel(label, *_):
            if label.startswith("复制"):
                raise InterruptedError()

        with self.assertRaises(InterruptedError):
            self.check("reuse", cancel)
        self.assertFalse(list(self.dst.parent.iterdir()))

        def collision(label, *_):
            if label.startswith("复制"):
                self.dst.write_bytes(b"keep")

        with self.assertRaises(FileExistsError):
            self.check("reuse", collision)
        self.assertEqual(self.dst.read_bytes(), b"keep")

    def test_paths(self):
        for p in ("../models", "//server/share", "relative"):
            with self.assertRaises(ValueError):
                self.check("reuse", path=p)

    def test_engine_backup(self):
        install.PORTABLE.mkdir(parents=True)
        install.COMFY.write_text("custom")
        result = self.check("repair", key="runtime", confirm=True)
        self.assertEqual(
            (
                self.base / result["backup"] / install.COMFY.relative_to(self.base)
            ).read_text(),
            "custom",
        )
