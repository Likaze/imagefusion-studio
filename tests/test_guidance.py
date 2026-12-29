import tempfile
from pathlib import Path
import unittest
from test_core import app, graph, types, config
import guidance
from workflow import plan_graph


class Guidance(unittest.TestCase):
    def test_krea_primary(self):
        t = types(graph("krea", config()))
        self.assertEqual(t["CLIPLoader"]["type"], "krea2")
        self.assertEqual(t["VAELoader"]["vae_name"], "qwen_image_vae.safetensors")
        self.assertEqual(
            [t["KSampler"][x] for x in ("steps", "cfg", "sampler_name", "scheduler")],
            [8, 1, "euler", "simple"],
        )
        self.assertNotIn("ControlNetLoader", t)

    def test_stack(self):
        guide = dict(
            checkpoint="other.safetensors",
            control="canny.safetensors",
            adapter="a.safetensors",
            vision="v.safetensors",
            guideOnly=True,
        )
        args = config(guide=guide)
        nodes = graph("anime", args, "x.png")
        t = types(nodes)
        self.assertIn("Canny", t)
        self.assertEqual(t["ControlNetLoader"]["control_net_name"], guide["control"])
        self.assertEqual(t["CheckpointLoaderSimple"]["ckpt_name"], guide["checkpoint"])
        self.assertEqual(t["KSampler"]["denoise"], 1)
        for key, name in (
            ("positive", "ControlNetApplyAdvanced"),
            ("negative", "ControlNetApplyAdvanced"),
            ("model", "IPAdapterAdvanced"),
        ):
            self.assertEqual(nodes[t["KSampler"][key][0]]["class_type"], name)
        self.assertEqual(t["KSampler"]["negative"][1], 1)
        self.assertIn("EmptyLatentImage", t)
        self.assertIn("IPAdapterAdvanced", types(plan_graph(dict(args, key="anime"))))
        self.assertNotIn(
            "Canny",
            types(graph("anime", config(guide=dict(guide, kind="map")), "x.png")),
        )

    def test_bad_paths_and_compatibility(self):
        for spec in [
            dict(checkpoint="../bad.safetensors"),
            dict(control="d:/x.safetensors"),
            dict(checkpoint="model.ckpt"),
            dict(adapter="x.safetensors"),
            dict(control="a.safetensors", weight=99),
        ]:
            with self.assertRaises(ValueError):
                graph("anime", config(guide=spec), "x.png")
        with self.assertRaises(ValueError):
            graph("krea", config(guide=dict(checkpoint="xl.safetensors")))
        with self.assertRaises(ValueError):
            graph("anime", config(guide=dict(control="a.safetensors")))

    def test_local_only_and_consent(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            for folder in guidance.FOLDERS.values():
                d = base / "models" / folder
                d.mkdir(parents=True)
                for name in ["demo.safetensors", "default.safetensors", "x.ckpt"]:
                    (d / name).write_bytes(b"test")
            cat = guidance.catalog(base, "default.safetensors")
            self.assertEqual(cat["checkpoint"], ["demo.safetensors"])
            guide = dict(adapter="demo.safetensors", vision="demo.safetensors")
            with self.assertRaises(ValueError):
                guidance.require(guide, cat, True)
            cat["plugin"] = True
            with self.assertRaises(ValueError):
                guidance.require(guide, cat, False)
            guidance.require(guide, cat, True)

    def test_regions(self):
        left = dict(x=0, y=0, width=50, height=100, strength=1.1, text="red hair")
        t = types(graph("anime", config(areas=[left])))
        self.assertEqual(t["ConditioningSetAreaPercentage"]["width"], 0.5)
        self.assertIn("ConditioningCombine", t)
        for areas in ([left] * 5, [dict(left, x=55)], [dict(left, strength=3)]):
            with self.assertRaises(ValueError):
                graph("anime", config(areas=areas))
        with self.assertRaises(ValueError):
            graph("krea", config(areas=[left]))
