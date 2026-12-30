"""Tests for the professional view and its portable ComfyUI API exports."""

import io
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

from test_core import app, graph, types
import workflow
from graph import validate_tuning


def draft(**values):
    return (
        dict(
            key="anime",
            shape=[512, 512],
            seed=4711,
            prompt="scenery",
            negative="text",
            compact=True,
        )
        | values
    )


class Workflow(unittest.TestCase):
    def test_profile_matches_worker(self):
        tuning = dict(steps=8, cfg=5.0, sampler="euler", scheduler="normal")
        payload = draft(tuning=tuning)
        preview = workflow.plan_graph(payload)
        self.assertEqual(preview, graph("anime", payload))
        self.assertEqual(len(preview), 7)
        values = types(preview)
        actual = values["KSampler"]
        for k, v in tuning.items():
            self.assertEqual(actual["sampler_name" if k == "sampler" else k], v)
        self.assertEqual(values["VAEDecodeTiled"]["tile_size"], 384)
        self.assertEqual(actual["seed"], 4711)
        self.assertEqual(actual["denoise"], 1)

    def test_defaults(self):
        for w, steps in ((512, 12), (768, 24)):
            g = types(workflow.plan_graph(draft(shape=[w, w])))
            self.assertEqual(g["KSampler"]["steps"], steps)
            self.assertEqual(g["KSampler"]["cfg"], 5.5)
            self.assertEqual(g["KSampler"]["sampler_name"], "dpmpp_2m")
            self.assertEqual(g["KSampler"]["scheduler"], "karras")

    def test_krea_keeps_its_own_workflow(self):
        payload = draft(
            key="krea",
            shape=[768, 768],
            tuning={"steps": 6},
            layers=[dict(file=r"fashion\film.safetensors", strength=0.4)],
        )
        g = types(workflow.plan_graph(payload))
        self.assertEqual(g["KSampler"]["steps"], 6)
        self.assertEqual(g["KSampler"]["cfg"], 1)
        self.assertEqual(g["KSampler"]["sampler_name"], "euler")
        self.assertEqual(g["KSampler"]["scheduler"], "simple")
        self.assertIn("ConditioningZeroOut", g)
        self.assertIn("LoraLoaderModelOnly", g)
        self.assertEqual(g["UNETLoader"]["unet_name"], "krea2_turbo_nvfp4.safetensors")

    def test_invalid_tuning(self):
        for key, bad in [
            ("anime", None),
            ("anime", ["cfg"]),
            ("anime", {"seed": 2}),
            ("anime", {"steps": True}),
            ("anime", {"steps": 4.5}),
            ("anime", {"steps": 3}),
            ("anime", {"steps": 41}),
            ("anime", {"cfg": True}),
            ("anime", {"cfg": float("nan")}),
            ("anime", {"cfg": float("inf")}),
            ("anime", {"cfg": 0.9}),
            ("anime", {"sampler": "arbitrary"}),
            ("anime", {"scheduler": "bad"}),
            ("krea", {"steps": 10001}), ("krea", {"steps": 0}),
            ("krea", {"cfg": 1}),
            ("fast", {"color": "none"}),
            ("detail", {"filter": "area"}),
            ("detail", {"color": "unverified"}),
        ]:
            with self.subTest(model=key, tuning=bad), self.assertRaises(ValueError):
                validate_tuning(key, bad)
        with patch.object(app, "job", {"state": "idle"}), self.assertRaises(ValueError):
            app.begin(dict(action="run", key="anime", tuning={"steps": 0}))

    def test_seed_and_files(self):
        for seed in (True, -1, None, 2**53, 6.2, "23"):
            with self.subTest(seed=seed), self.assertRaises(ValueError):
                graph("anime", draft(seed=seed))
        for path in (
            r"D:\home\file.safetensors",
            "../home.safetensors",
            "/home/file.safetensors",
            "file.pkl",
        ):
            with self.subTest(path=path), self.assertRaises(ValueError):
                workflow.plan_graph(draft(layers=[dict(file=path, strength=0.5)]))

    def test_empty_prompt_only_for_preview(self):
        data = draft(prompt="  ")
        g = workflow.plan_graph(data)
        texts = [
            n["inputs"]["text"]
            for n in g.values()
            if n["class_type"] == "CLIPTextEncode"
        ]
        self.assertEqual(texts, ["", "text"])
        with self.assertRaises(ValueError):
            workflow.plan_graph(data, exporting=True)

    def test_image_modes(self):
        d = draft(inputSize=[768, 517], scale=2)
        for method in ("lanczos", "bicubic", "area"):
            payload = dict(d, key="fast", tuning={"filter": method})
            g = types(workflow.plan_graph(payload))
            self.assertEqual(g["ImageScale"]["upscale_method"], method)
            self.assertNotIn(
                "ImageScale", types(workflow.plan_graph(dict(payload, scale=4)))
            )
        for method in ("lab", "wavelet", "adain", "none"):
            payload = dict(d, key="detail", tuning={"color": method})
            g = types(workflow.plan_graph(payload))
            self.assertEqual(
                g["SeedVR2PostProcessing"]["color_correction_method"], method
            )
            self.assertEqual(g["KSampler"]["steps"], 1)

    def test_portable_zip(self):
        data = draft(
            inputSize=[768, 517],
            denoise=0.4,
            tuning={"steps": 9},
            _mask="private.png",
            _path="private-folder",
        )
        raw = (app.UI / "before.png").read_bytes()
        with zipfile.ZipFile(io.BytesIO(workflow.package(data, [raw]))) as z:
            self.assertIsNone(z.testzip())
            name = next(n for n in z.namelist() if n.endswith(".json"))
            self.assertNotIn(b"private", z.read(name))
            g = json.loads(z.read(name))
            img = types(g)["LoadImage"]["image"]
            self.assertEqual(set(z.namelist()), {name, "README.txt", "input/" + img})
            self.assertEqual(z.read("input/" + img), raw)
            self.assertEqual(g, workflow.plan_graph(data, prefix=img[:-4]))
            self.assertNotIn("LoadImageMask", types(g))
            self.assertEqual(types(g)["KSampler"]["denoise"], 0.4)

    def test_invalid_export_releases_all_claimed_files(self):
        with tempfile.TemporaryDirectory() as folder, patch.object(app, "staged", {}):
            for key in ("image", "mask"):
                p = Path(folder, key + ".png")
                p.write_bytes((app.UI / "before.png").read_bytes())
                app.staged[key] = (p, 0)
            data = draft(inputSize=[768, 517], masked=True)
            with self.assertRaises(ValueError):
                app.export_workflow(dict(data, staged=["image", "image"]))
            self.assertEqual(len(app.staged), 2)
            with self.assertRaises(ValueError):
                app.export_workflow(dict(data, staged=["image", "mask"]))
            self.assertFalse(app.staged)
            self.assertEqual(list(Path(folder).iterdir()), [])
