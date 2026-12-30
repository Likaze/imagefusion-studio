import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import app
import install
import run
from graph import graph
from test_core import config, quiet, types


def layers():
    return [
        dict(role=r, file=r + ".safetensors", strength=v)
        for r, v in zip(("角色", "画风", "光影"), (0.85, 0.4, 0.25))
    ]


class Mixer(unittest.TestCase):
    def test_chain(self):
        g = graph(
            "anime", config(layers=layers(), negative="test", denoise=0.35), "in.png"
        )
        a = [(k, v["inputs"]) for k, v in g.items() if v["class_type"] == "LoraLoader"]
        self.assertEqual([x["strength_model"] for _, x in a], [0.85, 0.4, 0.25])
        for (prev, _), (_, curr) in zip(a, a[1:]):
            self.assertEqual(curr["model"], [prev, 0])
            self.assertEqual(curr["clip"], [prev, 1])
        self.assertEqual(types(g)["KSampler"]["denoise"], 0.35)
        self.assertEqual(types(g)["ImageScale"]["crop"], "center")
        self.assertEqual(types(g)["CLIPTextEncode"]["text"], "test")

    def test_krea(self):
        g = graph("krea", config(layers=layers()))
        self.assertEqual(
            sum(n["class_type"] == "LoraLoaderModelOnly" for n in g.values()), 3
        )
        self.assertEqual(types(g)["KSampler"]["cfg"], 1)
        self.assertIn("ConditioningZeroOut", types(g))
        self.assertNotIn("LoraLoader", types(g))

    def test_invalid(self):
        for bad in [
            layers()[:1] * 2,
            layers() + [dict(file="four", strength=0.4)],
            [dict(file="x", strength=float("nan"))],
            [dict(file="y", strength=1.1)],
        ]:
            with self.assertRaises(ValueError):
                graph("anime", config(layers=bad))

    def test_transparency_and_rescue(self):
        g = types(
            graph(
                "detail",
                config(inputSize=[193, 125], alpha=True, rescue=True),
                "abc.png",
            )
        )
        self.assertEqual(g["ImageScale"]["width"], 290)
        self.assertEqual(g["ImageScale"]["height"], 188)
        self.assertIn("JoinImageWithAlpha", g)
        self.assertEqual(g["VAEDecodeTiled"]["tile_size"], 320)
        self.assertEqual(g["SeedVR2PostProcessing"]["color_correction_method"], "lab")

    def test_odd_target(self):
        g = graph("detail", config(inputSize=[130, 98], alpha=True), "in.png")
        join = types(g)["JoinImageWithAlpha"]
        last = g[join["image"][0]]
        self.assertEqual(last["class_type"], "ImageScale")
        self.assertEqual(
            (last["inputs"]["width"], last["inputs"]["height"]), (195, 147)
        )
        self.assertEqual(
            g[last["inputs"]["image"][0]]["class_type"], "SeedVR2PostProcessing"
        )

    def test_tagger_is_separate(self):
        self.assertEqual(sum(f["size"] for f in install.TAGGER["files"]), 99138692)
        self.assertNotIn("tagger", run.PACKS)
        with self.assertRaises(ValueError):
            app.begin(dict(action="run", key="tagger"))

    def test_free_memory(self):
        with self.assertRaises(ValueError):
            run.risk(
                "krea", dict(vram=8 << 30, vfree=7 << 30, ram=16 << 30, free=3 << 30)
            )
        run.risk("anime", dict(vram=8 << 30, vfree=7 << 30, ram=16 << 30, free=3 << 30))


class Pipeline(unittest.TestCase):
    def setUp(self):
        self.tmp = ExitStack()
        self.addCleanup(self.tmp.close)
        self.calls = []
        for key, rv in dict(
            verify=True,
            runtime_ready=True,
            loras=[],
            room=None,
            machine=dict(ram=0, vram=0),
            shutdown=None,
            start_worker=(object(), 7),
            execute=None,
        ).items():
            setattr(
                self,
                key,
                self.tmp.enter_context(patch.object(run, key, return_value=rv)),
            )
        self.img = Path(__file__).resolve().parents[1] / "ui" / "before.png"

    def perform(self, n):
        run.process(
            "detail",
            config(),
            [self.img] * n,
            quiet,
            lambda name, cfg: self.calls.append((name, dict(cfg))),
        )

    def test_one_retry_same_seed(self):
        self.execute.side_effect = [run.MemoryLimit(), "ok"]
        self.perform(1)
        self.assertEqual(
            [x.args[1] for x in self.start_worker.call_args_list], [False, True]
        )
        a, b = [types(x.args[2]) for x in self.execute.call_args_list]
        self.assertEqual(a["KSampler"]["seed"], b["KSampler"]["seed"])
        self.assertEqual(a["UNETLoader"], b["UNETLoader"])
        self.assertIn("VAEDecodeTiled", b)
        self.assertTrue(self.calls[0][1]["rescue"])

    def test_preserve_completed(self):
        self.execute.side_effect = ["first", run.MemoryLimit(), run.MemoryLimit()]
        with patch.object(run.tiles, "enhance", side_effect=ValueError("tile failed")) as fallback:
            with self.assertRaisesRegex(ValueError, "tile failed"):
                self.perform(3)
            fallback.assert_called_once()
        self.assertEqual([c[0] for c in self.calls], ["first"])
        self.assertEqual(self.start_worker.call_count, 2)
        self.assertEqual(self.execute.call_count, 3)

    def test_verify_once(self):
        self.perform(3)
        self.assertEqual(len(self.calls), 3)
        self.assertEqual(self.start_worker.call_count, 1)
        self.assertEqual(self.verify.call_count, 2)
        with self.assertRaises(ValueError):
            self.perform(13)

    def test_no_execution_if_file_changed(self):
        self.verify.return_value = False
        with self.assertRaises(ValueError):
            self.perform(1)
        self.start_worker.assert_not_called()

    def test_stage_cleanup(self):
        base = Path(self.tmp.enter_context(tempfile.TemporaryDirectory()))
        with (
            patch.object(app, "BASE", base),
            patch.object(app, "room"),
            patch.object(app, "staged", {}),
            patch.object(app, "process", side_effect=ValueError("stopped")),
        ):
            (base / "input").mkdir()
            k = app.stage(self.img.read_bytes())
            with patch.object(app, "job", dict(state="busy", id="a" * 16)):
                with self.assertRaises(ValueError):
                    app.batch(dict(key="fast", staged=[k]))
            self.assertFalse(app.staged)
            self.assertEqual(list((base / "input").iterdir()), [])


class Hints(unittest.TestCase):
    def test_selective(self):
        from catalog import read_hint

        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "preset.safetensors"
            meta = file.with_suffix(".civitai.info")
            meta.write_text(
                '{"trainedWords":["storm","storm",14],"baseModel":"SDXL","model":{"name":"Sky"},"ignored":"secret"}'
            )
            self.assertEqual(
                read_hint(file),
                dict(title="Sky", base="SDXL", words=["storm"], tags=[]),
            )
            meta.write_bytes(b"[" * 1500 + b"]" * 1500)
            self.assertFalse(read_hint(file))
            meta.write_bytes(b" " * 300000)
            self.assertFalse(read_hint(file))
            file.with_suffix(".json").write_text('{"activation text":"field, sunrise"}')
            self.assertEqual(read_hint(file)["words"], ["field", "sunrise"])

    def test_catalog_companions(self):
        from catalog import read_hint

        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / "evening.v2.safetensors"
            plain = file.with_suffix(".info")
            plain.write_text(
                '{"name":"夕照","baseModel":"Krea 2","trainedWords":["evening"],'
                '"anomalous_custom_notes":"示例\\n效果：金色逆光\\n规格：小"}',
                encoding="utf-8-sig",
            )
            rg = file.with_suffix(".safetensors.rgthree-info.json")
            rg.write_text(
                '{"name":"Sun","baseModel":"Krea 2 Turbo","file":"../ignored",'
                '"trainedWords":[{"word":""},{"word":"rim"},{"word":"rim"},null],'
                '"userNote":"效果：侧光","ignored":"' + "X" * 275000 + '"}',
                encoding="utf-8",
            )
            self.assertEqual(
                read_hint(file),
                dict(
                    title="夕照",
                    base="Krea 2",
                    words=["evening"],
                    tags=[],
                    effect="金色逆光",
                ),
            )
            plain.unlink()
            self.assertEqual(
                read_hint(file),
                dict(
                    title="Sun",
                    base="Krea 2 Turbo",
                    words=["rim"],
                    tags=[],
                    effect="侧光",
                ),
            )
            rg.write_bytes(b"x" * 524289)
            self.assertFalse(read_hint(file))


class Installation(unittest.TestCase):
    def test_deny_unrequested_extra(self):
        for key, extra in [
            ("runtime", "krea"),
            ("tagger", "fast"),
            ("runtime", "unknown"),
        ]:
            with self.assertRaises(ValueError):
                app.begin(
                    dict(action="install", key=key, withModel=extra, experimental=True)
                )

    def test_one_model_only(self):
        for extra in (None, "fast", "detail", "anime"):
            data = dict(action="install", key="runtime", withModel=extra)
            with (
                patch.object(app, "install") as get,
                patch.object(app, "device_check", return_value={"missing": {}}),
                patch.object(app, "preflight", return_value=0),
                patch.object(app, "room"),
                patch.object(app, "job", {"state": "idle"}),
            ):
                app.begin(data)
                app.worker.join(3)
                self.assertEqual(app.job["state"], "success")
                self.assertEqual(
                    [c.args[0] for c in get.call_args_list],
                    ["runtime"] + ([extra] if extra else []),
                )


class LocalImages(unittest.TestCase):
    def test_preview_scope(self):
        from catalog import preview_bytes, hints

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            name = "model.safetensors"
            (root / name).touch()
            png = (
                Path(__file__).resolve().parents[1] / "ui" / "before.png"
            ).read_bytes()
            path = root / "model.preview.png"
            path.write_bytes(png)
            self.assertEqual(preview_bytes(root, name, [name]), (png, "image/png"))
            self.assertTrue(hints(root, [name])[name]["preview"])
            with self.assertRaises(ValueError):
                preview_bytes(root, name, [])
            path.write_bytes(b"not a png")
            with self.assertRaises(ValueError):
                preview_bytes(root, name, [name])
            path.write_bytes(b"0" * (4194304 + 1))
            self.assertFalse(hints(root, [name]))
