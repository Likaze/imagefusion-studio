from pathlib import Path
from unittest.mock import patch
import tempfile, unittest, json
from test_core import app


class Activity(unittest.TestCase):
    def test_skips_corrupt_rows_and_tracks_changed_preview(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(app, "BASE", Path(tmp)),
            patch.object(app, "MODELS", Path(tmp) / "models"),
            patch.object(
                app, "machine", side_effect=AssertionError("unexpected gpu scan")
            ),
            patch.object(
                app, "loras", side_effect=AssertionError("unexpected model scan")
            ),
        ):
            app.prepare()
            with app.db() as c:
                for i, raw in enumerate([json.dumps(dict(key="anime")), "bad", "[]"]):
                    name = f"Mica_{i}_.png"
                    (Path(tmp) / "output" / name).write_bytes(b"test")
                    c.execute("INSERT INTO art VALUES(?,?)", (name, raw))
            one = app.activity()["gallery"]
            self.assertEqual(len(one), 1)
            (Path(tmp) / "output" / one[0]["file"]).write_bytes(b"updated")
            self.assertNotEqual(
                one[0]["previewVersion"], app.activity()["gallery"][0]["previewVersion"]
            )
