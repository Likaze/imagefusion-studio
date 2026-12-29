import hashlib
import io
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app
from graph import PACKS, graph
from install import download, verify
from run import validate_png


def quiet(*args):
    pass


def config(**args):
    return {
        "scale": 1.5,
        "inputSize": [1920, 1080],
        "shape": [768, 768],
        "prompt": "landscape",
        "seed": 123,
        **args,
    }


def types(g):
    return {n["class_type"]: n["inputs"] for n in g.values()}


class LockedModels(unittest.TestCase):
    def test_manifest(self):
        self.assertEqual(set(PACKS), {"fast", "detail", "anime", "krea"})
        self.assertEqual(
            [f["file"] for f in PACKS["krea"]["files"]],
            [
                "diffusion_models/krea2_turbo_nvfp4.safetensors",
                "text_encoders/qwen3vl_4b_fp8_scaled.safetensors",
                "vae/qwen_image_vae.safetensors",
            ],
        )
        self.assertEqual(
            [f["file"] for f in PACKS["detail"]["files"]],
            [
                "diffusion_models/seedvr2_3b_int8_convrot.safetensors",
                "vae/seedvr2_ema_vae_fp16.safetensors",
            ],
        )
        self.assertEqual(sum(f["size"] for f in PACKS["krea"]["files"]), 13169942662)
        for pack in PACKS.values():
            for f in pack["files"]:
                self.assertRegex(f["sha256"], "^[a-f0-9]{64}$")
                self.assertTrue(f["url"].endswith("/" + Path(f["file"]).name))

    def test_krea_is_opt_in(self):
        for act in ("install", "run"):
            with self.assertRaises(ValueError):
                app.begin({"key": "krea", "action": act})
        with self.assertRaises(ValueError):
            app.begin({"key": "raw", "action": "install"})

    def test_seed(self):
        d = types(graph("detail", config(), "test.png"))
        self.assertEqual(d["ImageScale"]["width"], 2880)
        self.assertEqual(d["KSampler"]["steps"], 1)
        self.assertEqual(
            d["UNETLoader"]["unet_name"], "seedvr2_3b_int8_convrot.safetensors"
        )
        self.assertIn("SeedVR2PostProcessing", d)
        doubled = types(graph("detail", config(scale=2), "test.png"))
        self.assertEqual(doubled["ImageScale"]["width"], 3840)

    def test_fast(self):
        d = types(graph("fast", config(), "test.png"))
        self.assertEqual(
            d["UpscaleModelLoader"]["model_name"], "RealESRGAN_x4plus_anime_6B.pth"
        )
        self.assertNotIn("UNETLoader", d)
        self.assertEqual(d["ImageScale"]["height"], 1620)

    def test_krea(self):
        d = types(graph("krea", config()))
        self.assertEqual(d["UNETLoader"]["unet_name"], "krea2_turbo_nvfp4.safetensors")
        self.assertEqual(
            d["CLIPLoader"]["clip_name"], "qwen3vl_4b_fp8_scaled.safetensors"
        )
        self.assertEqual(d["EmptyLatentImage"]["batch_size"], 1)
        self.assertEqual(d["KSampler"]["steps"], 8)
        with self.assertRaises(ValueError):
            graph("krea", config(), "test.png")

    def test_anime_and_lora(self):
        d = types(graph("anime", config(lora="test.safetensors"), "test.png"))
        self.assertIn("LoraLoader", d)
        self.assertIn("VAEEncode", d)
        self.assertEqual(
            d["CheckpointLoaderSimple"]["ckpt_name"], "Illustrious-XL-v0.1.safetensors"
        )
        self.assertEqual(types(graph("anime", config(shape=[4096, 4096])))["EmptyLatentImage"]["width"], 4096)
        with self.assertRaises(ValueError):
            graph("anime", config(shape=[4097, 4096]))

    def test_image(self):
        self.assertEqual(validate_png((app.UI / "before.png").read_bytes()), [768, 517])
        self.assertEqual(validate_png((app.UI / "after.png").read_bytes()), [1536, 1034])
        with self.assertRaises(ValueError):
            validate_png(b"not a png")


class Integrity(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.dest = Path(temp.name) / "small.bin"
        self.item = dict(
            file="small.bin",
            size=6,
            sha256=hashlib.sha256(b"123456").hexdigest(),
            url="https://example.invalid/small.bin",
        )

    def response(self, data, code=200):
        r = io.BytesIO(data)
        r.headers = {"Content-Length": str(len(data)), "Content-Range": "bytes 3-5/6"}
        r.status = code
        r.url = self.item["url"]
        return r

    def test_resume(self):
        self.dest.with_suffix(".bin.part").write_bytes(b"123")
        with patch("install.urlopen", return_value=self.response(b"456", 206)) as mock:
            download(self.item, self.dest, quiet)
            self.assertEqual(mock.call_args.args[0].headers["Range"], "bytes=3-")
        self.assertTrue(verify(self.item, self.dest, quiet))

    def test_corrupt_does_not_publish(self):
        with (
            patch("install.urlopen", return_value=self.response(b"BADBAD")),
            self.assertRaises(ValueError),
        ):
            download(self.item, self.dest, quiet)
        self.assertFalse(self.dest.exists())

    def test_existing_wrong_kept(self):
        self.dest.write_bytes(b"ABCDEF")
        with self.assertRaises(ValueError):
            download(self.item, self.dest, quiet)
        self.assertEqual(self.dest.read_bytes(), b"ABCDEF")


if __name__ == "__main__":
    unittest.main()
