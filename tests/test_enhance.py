"""Verify requested dimensions without loading weights or allocating large tensors."""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
from image_limits import input_size, target
from workflow import plan_graph


def plan(key, factor, size=(1206, 1484)):
    nodes = plan_graph(dict(key=key, seed=1, inputSize=list(size), scale=factor))
    return {n["class_type"]: n["inputs"] for n in nodes.values()}


class Enhancement(unittest.TestCase):
    def test_regression_and_custom(self):
        for mode in ["fast", "detail"]:
            for scale, shape in [(1.5, (1809, 2226)), (2, (2412, 2968)),
                                 (2.25, (2714, 3339)), (4, (4824, 5936))]:
                with self.subTest(mode=mode, scale=scale):
                    nodes = plan(mode, scale)
                    self.assertEqual(target(mode, [1206, 1484], scale), shape)
                    self.assertEqual("ImageUpscaleWithModel" in nodes, mode == "fast")
                    self.assertEqual("SeedVR2Preprocess" in nodes, mode == "detail")
                    if mode == "fast" and scale == 4:
                        self.assertNotIn("ImageScale", nodes)
                    else:
                        resize = nodes["ImageScale"]
                        self.assertEqual((resize["width"], resize["height"]), shape)
                    if mode == "detail" and scale == 4:
                        self.assertIn("VAEDecodeTiled", nodes)
                        self.assertIn("VAEEncodeTiled", nodes)

    def test_node_specific_limits(self):
        for mode in ("fast", "detail"):
            self.assertEqual(plan(mode, 2, (8192, 1024))["ImageScale"]["width"], 16384)
            with self.assertRaisesRegex(ValueError, "16384"):
                plan(mode, 2, (8193, 1024))
            for bad in (None, True, -1, 0, .9, float("inf"), float("nan"), "2"):
                with self.assertRaises(ValueError):
                    plan(mode, bad)
        self.assertIn("ImageUpscaleWithModel", plan("fast", 4, (4200, 1200)))
        with self.assertRaisesRegex(ValueError, "短边"):
            plan("detail", 1, (1, 60))
        self.assertEqual(input_size([7680, 4320]), [7680, 4320])
        with self.assertRaises(ValueError):
            input_size([8192, 8192])
