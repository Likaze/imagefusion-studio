"""Resource-aware generation, selected areas and interrupted downloads."""

import hashlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app
import diagnose
import install
import run
from graph import graph
from test_core import config, types, quiet


class Selection(unittest.TestCase):
    def test_preview_only_for_anime(self):
        quick = config(shape=[512, 512])
        self.assertEqual(types(graph("anime", quick))["KSampler"]["steps"], 12)
        self.assertEqual(types(graph("anime", config()))["KSampler"]["steps"], 24)
        # The same dimensions on Turbo must keep the Krea sampler.
        self.assertEqual(types(graph("krea", quick))["KSampler"]["steps"], 8)

    def test_composite_retains_original(self):
        g = graph("anime", config(_mask="mark.png", compact=True), "photo.png")
        refs = {v["class_type"]: [k, 0] for k, v in g.items()}
        inputs = types(g)
        blend = inputs["ImageCompositeMasked"]
        self.assertEqual(blend["destination"], refs["LoadImage"])
        self.assertEqual(blend["source"], refs["VAEDecodeTiled"])
        self.assertEqual(blend["mask"], refs["LoadImageMask"])
        self.assertEqual(inputs["SetLatentNoiseMask"]["mask"], blend["mask"])
        self.assertEqual(inputs["LoadImageMask"]["channel"], "red")
        self.assertEqual(inputs["SaveImage"]["images"], refs["ImageCompositeMasked"])

    def test_invalid_selection(self):
        for key, img, mask in (
            ("krea", "a.png", "b.png"),
            ("anime", None, "b.png"),
            ("anime", "a.png", "../b.png"),
        ):
            with self.assertRaises(ValueError):
                graph(key, config(_mask=mask), img)

    def test_clean_temp_files(self):
        for filename, exc in (("after.png", ValueError), ("before.png", app.Cancel)):
            with tempfile.TemporaryDirectory() as d:
                src = Path(d) / "image.png"
                mask = Path(d) / "mask.png"
                src.write_bytes((app.UI / "before.png").read_bytes())
                mask.write_bytes((app.UI / filename).read_bytes())
                with (
                    patch.object(app, "staged", {"a": (src, 1), "m": (mask, 1)}),
                    patch.object(app, "job", dict(id="x")),
                    patch.object(app, "process", side_effect=app.Cancel) as call,
                ):
                    with self.assertRaises(exc):
                        app.batch(
                            dict(key="anime", staged=["a"], mask="m", shape=[768, 517])
                        )
                    self.assertEqual(call.called, exc == app.Cancel)
                    self.assertEqual(app.staged, {})
                    self.assertFalse(list(Path(d).iterdir()))


class Laptop(unittest.TestCase):
    def test_laptop_profile(self):
        self.assertTrue(
            run.compact_mode(
                dict(vram=8 << 30, vfree=7 << 30, ram=16 << 30, free=6 << 30)
            )
        )
        self.assertFalse(
            run.compact_mode(
                dict(vram=16 << 30, vfree=14 << 30, ram=32 << 30, free=24 << 30)
            )
        )
        self.assertIn("--disable-pinned-memory", run.launch_options(5500, False, True))
        self.assertIn("--cpu-vae", run.launch_options(5500, True, True))
        for rescue, size in ((False, 384), (True, 320)):
            g = graph("anime", config(rescue=rescue, compact=True), "photo.png")
            for node in ("VAEEncodeTiled", "VAEDecodeTiled"):
                self.assertEqual(types(g)[node]["tile_size"], size)

    def test_node_check(self):
        info = {
            key: {} for group in diagnose.required_nodes().values() for key in group
        }
        info["CLIPLoader"] = dict(input=dict(required=dict(type=[["krea2"]])))
        self.assertEqual(diagnose.inspect_nodes(info), {})
        del info["LoadImageMask"]
        self.assertEqual(diagnose.inspect_nodes(info), {"anime": ["LoadImageMask"]})

    def test_poll_does_not_repeat_generation(self):
        proc = Mock()
        proc.poll.return_value = None
        with (
            patch.object(run, "api", side_effect=[TimeoutError, {"one": "ok"}]) as api,
            patch.object(run.time, "sleep"),
        ):
            self.assertEqual(run.read_history(proc, 1234, "one", quiet), "ok")
            self.assertEqual(
                [c.args for c in api.call_args_list], [(1234, "history/one")] * 2
            )
        proc.poll.return_value = 0xC000012D
        self.assertIn("内存", str(run.engine_exited(proc)))


class Download(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dest = Path(tmp.name) / "small.bin"
        self.part = self.dest.with_suffix(".bin.part")
        self.item = dict(
            file=self.dest.name,
            url="https://example.org/small",
            size=6,
            sha256=hashlib.sha256(b"abcdef").hexdigest(),
        )

    def response(self, start, data):
        f = io.BytesIO(data)
        f.status = 206
        f.url = self.item["url"]
        f.headers = {"Content-Range": f"bytes {start}-{start + len(data) - 1}/6"}
        return f

    def test_resume(self):
        def cancel(label, done, total):
            if label.startswith("下载 "):
                raise app.Cancel

        with (
            patch.object(install, "CHUNK", 3),
            patch.object(
                install,
                "urlopen",
                side_effect=[self.response(0, b"abc"), self.response(3, b"def")],
            ) as fetch,
        ):
            with self.assertRaises(app.Cancel):
                install.download(self.item, self.dest, cancel)
            self.assertEqual(install.pending(self.item, self.dest)["saved"], 3)
            install.download(self.item, self.dest, quiet)
            self.assertEqual(
                [c.args[0].get_header("Range") for c in fetch.call_args_list],
                ["bytes=0-2", "bytes=3-5"],
            )
            self.assertEqual(self.dest.read_bytes(), b"abcdef")
            self.assertFalse(self.part.exists())

    def test_wrong_offset(self):
        self.part.write_bytes(b"abc")
        with patch.object(install, "urlopen", return_value=self.response(0, b"abc")):
            with self.assertRaises(ValueError):
                install.download(self.item, self.dest, quiet)
        self.assertEqual(self.part.read_bytes(), b"abc")
        self.assertFalse(self.dest.exists())

    def test_partial_plan_accounts_for_bytes_on_disk(self):
        with (
            patch.object(install, "MODELS", self.dest.parent),
            patch.dict(install.ALL_PACKS, {"sample": {"files": [self.item]}}),
        ):
            self.part.write_bytes(b"abc")
            plan = install.plan("sample")
            self.assertEqual(
                (plan["download"], plan["resume"], plan["required"]),
                (3, 3, install.MODEL_RESERVE + 3),
            )
            self.part.write_bytes(b"abcdef")
            self.assertEqual(install.preflight("sample"), 0)
            with patch.object(install, "urlopen") as fetch:
                install.download(self.item, self.dest, quiet)
                fetch.assert_not_called()
            self.assertEqual(self.dest.read_bytes(), b"abcdef")

    def test_preflight_keeps_local_files(self):
        self.dest.write_bytes(b"mine")
        with (
            patch.object(install, "MODELS", self.dest.parent),
            patch.dict(install.ALL_PACKS, {"sample": {"files": [self.item]}}),
        ):
            with self.assertRaisesRegex(ValueError, "同名文件"):
                install.preflight("sample")
            self.assertEqual(self.dest.read_bytes(), b"mine")

    def test_runtime_check_failure_does_not_download_model(self):
        with (
            patch.object(app.sys, "platform", "win32"),
            patch.object(app, "job", {}),
            patch.object(
                app,
                "device_check",
                return_value={"missing": {"anime": ["LoadImageMask"]}},
            ),
            patch.object(app, "room"),
            patch.object(app, "preflight", return_value=0),
            patch.object(app.traceback, "print_exc"),
            patch.object(app, "install") as install_model,
        ):
            app.task(dict(key="runtime", action="install", withModel="anime"))
            install_model.assert_called_once_with("runtime", app.tick)
            self.assertEqual(app.job["state"], "error")
            self.assertIn("未下载模型", app.job["label"])
