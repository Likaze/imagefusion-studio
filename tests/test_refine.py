"""Portable low-strength second-pass diagrams. No image weights required."""

import unittest
from test_core import graph, types
import workflow
import diagnose


def config(side=768, **overrides):
    return (
        dict(
            key="anime",
            prompt="railway",
            inputSize=[512, 512],
            shape=[side, side],
            refine=True,
            seed=4711,
            denoise=0.22,
            compact=True,
        )
        | overrides
    )


def parts(g, cls):
    return [
        (ident, node["inputs"])
        for ident, node in g.items()
        if node["class_type"] == cls
    ]


class Refinement(unittest.TestCase):
    def test_four_crops_and_composite(self):
        for side in [768, 1024]:
            data = config(side)
            plan = workflow.plan_graph(data)
            self.assertEqual(plan, graph("anime", data, "Mica-reference.png"))
            self.assertEqual(len(plan), 21)
            patches = parts(plan, "LatentCrop")
            sampled = parts(plan, "KSampler")
            merged = parts(plan, "LatentComposite")
            parent = parts(plan, "VAEEncodeTiled")[0][0]
            previous = parent
            self.assertEqual((len(patches), len(sampled), len(merged)), (4, 4, 4))
            for i, ((crop, c), (sample, s), (combined, m)) in enumerate(
                zip(patches, sampled, merged)
            ):
                self.assertEqual(c["samples"], [parent, 0])
                self.assertEqual(s["latent_image"], [crop, 0])
                self.assertEqual(m["samples_from"], [sample, 0])
                self.assertEqual(m["samples_to"], [previous, 0])
                self.assertEqual(
                    (s["steps"], s["seed"], s["denoise"]), (4, 4711 + i, 0.22)
                )
                self.assertEqual(c["width"], c["height"])
                self.assertEqual(c["width"] * 2 - side, 128)
                self.assertEqual(m["feather"], 64)
                self.assertEqual((c["x"], c["y"]), (m["x"], m["y"]))
                self.assertEqual(
                    (c["x"], c["y"]),
                    ((side - c["width"]) * (i % 2), (side - c["height"]) * (i // 2)),
                )
                previous = combined
            self.assertEqual(types(plan)["VAEDecodeTiled"]["samples"], [previous, 0])
            cm = types(plan)["ColorTransfer"]
            self.assertEqual(cm["image_ref"], [parts(plan, "ImageScale")[0][0], 0])
            self.assertEqual(
                cm["image_target"], [parts(plan, "VAEDecodeTiled")[0][0], 0]
            )
            self.assertEqual(cm["strength"], 0.7)
            self.assertEqual(
                types(plan)["SaveImage"]["images"],
                [parts(plan, "ColorTransfer")[0][0], 0],
            )

    def test_no_new_models_or_lora_copies(self):
        data = config(
            seed=2**53 - 1,
            tuning={"steps": 6, "match": 0, "sampler": "euler"},
            layers=[dict(file="mist.safetensors", strength=0.4)],
        )
        plan = workflow.plan_graph(data)
        self.assertNotIn("ColorTransfer", types(plan))
        self.assertNotIn("UpscaleModelLoader", types(plan))
        self.assertEqual(len(parts(plan, "CheckpointLoaderSimple")), 1)
        self.assertEqual(len(parts(plan, "LoraLoader")), 1)
        samplers = [v for _, v in parts(plan, "KSampler")]
        self.assertEqual([v["seed"] for v in samplers], [2**53 - 1, 0, 1, 2])
        self.assertTrue(
            all(v["steps"] == 6 and v["sampler_name"] == "euler" for v in samplers)
        )
        data["rescue"] = True
        smaller = graph("anime", data, "test.png")
        self.assertEqual(parts(plan, "KSampler"), parts(smaller, "KSampler"))
        self.assertEqual(types(smaller)["VAEDecodeTiled"]["tile_size"], 320)

    def test_ineligible_combinations(self):
        for override in [
            dict(key="krea"),
            dict(key="detail"),
            dict(refine="yes"),
            dict(masked=True),
            dict(shape=[768, 1024]),
            dict(inputSize=None),
            dict(inputSize=[513, 512]),
            dict(denoise=0.41),
            dict(tuning=dict(steps=13)),
            dict(tuning=dict(match=1.1)),
            dict(tuning=dict(match=True)),
            dict(tuning=dict(match=float("nan"))),
            dict(tuning=dict(match=0.6), refine=False),
        ]:
            with self.subTest(**override), self.assertRaises(ValueError):
                workflow.plan_graph(config(**override))

    def test_default_still_full(self):
        plan = workflow.plan_graph(config(refine=False))
        self.assertEqual(len(parts(plan, "KSampler")), 1)
        self.assertEqual(types(plan)["KSampler"]["steps"], 24)
        for name in ("LatentCrop", "LatentComposite", "ColorTransfer"):
            self.assertNotIn(name, types(plan))
            self.assertIn(name, diagnose.required_nodes()["anime"])
