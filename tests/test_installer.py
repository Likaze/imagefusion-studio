"""Check the uninstall list, without running a Windows installer."""
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
import build_installer


class Installer(unittest.TestCase):
    def test_remove_only_owned_files(self):
        instructions = build_installer.removal(
            ["ImageFusion.exe", "ui/app.js", "engine/vendor/runtime.whl", "LICENSE"]
        )
        self.assertIn(r'Delete "$INSTDIR\ui\app.js"', instructions)
        self.assertNotIn("ImageFusion.exe", instructions)
        self.assertNotIn("/r", instructions.lower())
        self.assertLess(
            instructions.index(r'RMDir "$INSTDIR\engine\vendor"'),
            instructions.index(r'RMDir "$INSTDIR\engine"'),
        )

    def test_refuse_unsafe_destinations(self):
        for path in [
            "data/models/x", "DATA/gallery.db", "data", "ui/../data/a",
            "/outside", "C:/outside", "$DESKTOP/x", "ui/*.js", "ui/a\nb",
            "data./test", "ui/app.js/../x", "a//b", "ui/APP.js",
        ]:
            with self.subTest(path=path), self.assertRaises(ValueError):
                build_installer.removal(["ui/app.js", path])
