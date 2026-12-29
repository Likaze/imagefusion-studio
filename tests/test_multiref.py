"""Check the complete local path up to ComfyUI submission without loading weights."""
from pathlib import Path
import json
import tempfile
import unittest
from unittest.mock import Mock, patch

from test_core import app, config, types
import projects
import render_queue
import run
import workflow


class MultiReference(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        self.enterContext(patch.multiple(app, BASE=base, MODELS=base / "models",
                                        staged={}, job=dict(id="test", state="busy",
                                                            action="run", files=[])))
        self.enterContext(patch.object(app, "room"))
        app.prepare()
        self.raw = (Path(__file__).resolve().parents[1] / "ui/before.png").read_bytes()
        self.draft = config(key="krea", action="run", experimental=True,
                            guide={"styleRef":True}, inputSize=run.validate_png(self.raw))

    def test_all_counts_are_one_job_with_ordered_conditioning(self):
        for count in range(1, 7):
            with self.subTest(count=count):
                app.job["files"] = []
                ids = [app.stage(self.raw) for _ in range(count)]
                ticket = render_queue.Ticket(dict(self.draft, staged=ids), app.staged)
                self.addCleanup(ticket.release)
                self.assertEqual(ticket.detail()["amount"], 1)
                paths = [ticket.inputs[i] for i in ids]
                preview = workflow.plan_graph(dict(self.draft, styleCount=count))
                execute = Mock(return_value=f"Mica_{count:05d}_.png")
                with patch.multiple(run, runtime_ready=lambda: True, room=Mock(), loras=lambda: [],
                                    verify=Mock(return_value=True), machine=lambda: dict(vram=0,ram=0),
                                    start_worker=Mock(return_value=(object(),7)), shutdown=Mock(),
                                    api=Mock(return_value=types(preview)), execute=execute):
                    app.batch(ticket.data, ticket)
                execute.assert_called_once()
                g = execute.call_args.args[2]
                def source(edge):
                    return g[edge[0]]["inputs"]
                sampler = types(g)["KSampler"]
                link = source(sampler["positive"])["conditioning"]
                tail = []
                while g[link[0]]["class_type"] == "ReferenceLatent":
                    current = source(link)
                    scale = source(source(current["latent"])["pixels"])
                    tail.insert(0, source(scale["image"])["image"])
                    link = current["conditioning"]
                first = [source(source(link)[k])["image"] for k in ("image1","image2","image3")
                         if k in source(link)]
                self.assertEqual(first+tail, [p.name for p in paths])
                self.assertEqual(len(tail), max(0,count-3))
                with app.db() as c:
                    meta = json.loads(c.execute("SELECT info FROM art WHERE file=?",
                                                (app.job["files"][0],)).fetchone()[0])
                self.assertNotIn("_refs", meta)
                self.assertEqual(meta.get("styleCount",1),count)
                ticket.release()
                self.assertFalse(any(p.exists() for p in paths))

    def test_reject_seven_and_wrong_mode(self):
        for n, guide in [(7, {"styleRef":True}), (2, {})]:
            with self.assertRaises(ValueError):
                workflow.plan_graph(dict(self.draft, styleCount=n, guide=guide))
            ids = [app.stage(self.raw) for _ in range(n)]
            with self.assertRaises(ValueError):
                render_queue.Ticket(dict(self.draft, staged=ids, guide=guide), app.staged)
            self.assertTrue(all(i in app.staged for i in ids))

    def test_extra_images_retained_after_restart(self):
        with app.db() as c:
            refs = [projects.upload(c,self.raw+bytes([i])) for i in range(6)]
        with app.db() as c:
            projects.action(c, dict(op="save", name="六张", doc=dict(recipe=self.draft,
                            image=refs[0], extraImages=refs[1:])))
        app.prepare()
        with app.db() as c:
            data = projects.action(c,dict(op="open", id=projects.items(c)[0]["id"]))["doc"]
            self.assertEqual([data["image"], *data["extraImages"]],refs)
            for i,digest in enumerate(refs):
                self.assertEqual(projects.image(c,digest), self.raw+bytes([i]))

    def test_sdxl_adapter_batch_shapes_and_methods(self):
        for n in range(2, 7):
            for combine in ("average", "norm average", "concat", "add", "subtract"):
                with self.subTest(n=n, combine=combine):
                    guide = dict(adapter="face.safetensors", vision="clip.safetensors",
                                 control="pose.safetensors", kind="map", combine=combine)
                    data = dict(self.draft, key="anime", guide=guide, styleCount=n, shape=[512,1080])
                    g = workflow.plan_graph(data)
                    nodes = types(g)
                    ip = nodes["IPAdapterAdvanced"]
                    self.assertEqual(ip["combine_embeds"], combine)
                    self.assertEqual(nodes["KSampler"]["steps"], 24)
                    self.assertEqual(nodes["ControlNetApplyAdvanced"]["image"], nodes["VAEEncode"]["pixels"])
                    images = []
                    link = ip["image"]
                    while g[link[0]]["class_type"] == "ImageBatch":
                        batch = g[link[0]]["inputs"]
                        images.insert(0, batch["image2"])
                        link = batch["image1"]
                    images.insert(0,link)
                    self.assertEqual(len(images),n)
                    for i, link in enumerate(images):
                        crop = g[link[0]]["inputs"]
                        self.assertEqual((crop["width"],crop["height"],crop["crop"]), (512,512,"center"))
                        name = g[crop["image"][0]]["inputs"]["image"]
                        self.assertEqual(name,"Mica-reference"+(f"-ref{i+1}" if i else "")+".png")

    def test_sdxl_reject_mixed_or_incomplete_references(self):
        guide = dict(adapter="a.safetensors", vision="v.safetensors")
        for n, options, mask in [(7,guide,False), (2,guide,True), (2,{},False),
                                  (2,dict(guide,combine="unknown"),False)]:
            with self.assertRaises(ValueError):
                workflow.plan_graph(dict(self.draft,key="anime",styleCount=n,guide=options,masked=mask))
