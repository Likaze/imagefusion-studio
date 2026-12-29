"""Local checks of the 2.0.3 additions. No downloads, engine or GPU required."""

import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app
import run
from graph import STYLE_LORA, KREA_PACKS, graph, weights_for
from test_core import config, types


class KreaUpdate(unittest.TestCase):
    def test_precision_and_required_files(self):
        for variant in {"krea", *KREA_PACKS} - {"kreaStyle"}:
            with self.subTest(variant=variant):
                guide = dict(variant=variant)
                base = weights_for("krea", guide)
                self.assertEqual(len(base), 3)
                nodes = types(graph("krea", config(guide=guide, shape=[1920, 1080])))
                self.assertEqual(nodes["UNETLoader"]["unet_name"], Path(base[0]["file"]).name)
                self.assertEqual(nodes["EmptyLatentImage"]["width"], 1920)
                guide.update(styleRef=True, weight=0.7)
                files = weights_for("krea", guide)
                self.assertEqual(files[:3], base)
                self.assertEqual(Path(files[3]["file"]).name, STYLE_LORA)
                nodes = types(graph("krea", config(guide=guide), "ref.png"))
                self.assertEqual(nodes["LoraLoaderModelOnly"]["strength_model"], .7)
                self.assertEqual(nodes["FluxKontextMultiReferenceLatentMethod"]
                                 ["reference_latents_method"], "index_timestep_zero")
                self.assertIn("image1", nodes["TextEncodeQwenImageEditPlus"])
                self.assertNotIn("ImageScale", nodes)

    def test_reference_constraints(self):
        for guide, image, mask in [
            ({"styleRef": True}, None, None),
            ({"styleRef": True}, "ref.png", "mask.png"),
            ({"styleRef": True, "weight": 0}, "ref.png", None),
            ({"variant": "kreaStyle"}, None, None),
            ({"variant": "../model"}, None, None),
        ]:
            with self.assertRaises(ValueError):
                graph("krea", config(guide=guide, _mask=mask), image)

    def test_canvas_sizes(self):
        for shape in [[16, 16], [1208, 1488], [16384, 2048]]:
            graph("krea", config(shape=shape))
        for shape in [[8, 8], [1206, 1484], [16392, 1024], [16384, 2056]]:
            with self.assertRaises(ValueError):
                graph("krea", config(shape=shape))

    def test_dedicated_lora_is_not_a_user_layer(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(run, "MODELS", Path(tmp)):
            folder = Path(tmp) / "loras"
            folder.mkdir()
            (folder / STYLE_LORA).touch()
            (folder / "art.safetensors").touch()
            self.assertEqual(run.loras(), ["art.safetensors"])


class DeleteWork(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        self.enterContext(patch.multiple(app, BASE=self.root, MODELS=self.root / "models"))
        app.prepare()
        self.file = self.root / "output" / "Mica_00014_.png"
        self.file.write_bytes(b"original")
        with app.db() as c:
            c.execute("INSERT INTO art VALUES (?,?)", (self.file.name, json.dumps({"key":"krea"})))
        self.version = app.gallery()[0]["previewVersion"]

    def test_stale_or_unknown_file(self):
        self.file.write_bytes(b"changed image")
        with self.assertRaises(ValueError):
            app.remove_art(self.file.name, self.version)
        other = self.file.with_name("Mica_00015_.png")
        other.write_bytes(b"untracked")
        version = f"{other.stat().st_mtime_ns}-{other.stat().st_size}"
        for name in ["../output/" + other.name, other.name]:
            with self.assertRaises(ValueError):
                app.remove_art(name, version)
        self.assertTrue(other.is_file())
        self.assertEqual(len(app.gallery()), 1)

    def test_move_failure_keeps_record(self):
        with patch.object(Path, "rename", side_effect=OSError("busy")):
            with self.assertRaises(OSError):
                app.remove_art(self.file.name, self.version)
        self.assertEqual(len(app.gallery()), 1)
        self.assertTrue(self.file.is_file())
        app.remove_art(self.file.name, self.version)
        self.assertFalse(app.gallery())
        self.assertEqual(next((self.root / "trash").iterdir()).read_bytes(), b"original")
