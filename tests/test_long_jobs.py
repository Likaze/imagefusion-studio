"""Regression checks for long inference, cancellation and SDXL trials."""
import sys
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "engine"))
import run
import render_queue
from test_core import config, quiet


class LongJobs(unittest.TestCase):
    def test_heartbeat_can_recover_and_cancel(self):
        proc = Mock()
        proc.poll.return_value = None
        with patch.object(run.time, "sleep"), patch.object(
            run, "api", side_effect=[TimeoutError]*5 + [{"one":"ok"},TimeoutError]
        ):
            self.assertEqual(run.read_history(proc,1234,"one",quiet),"ok")
            with self.assertRaises(InterruptedError):
                run.read_history(proc,1234,"one",Mock(side_effect=InterruptedError))

    def test_cooldown_and_memory_recovery(self):
        monitor = run.Monitor(quiet)
        release = Mock()
        with patch.object(run.time,"sleep"), patch.object(run.time,"monotonic",side_effect=range(10,500,10)), patch.object(
            run,"machine",side_effect=[
                dict(temp=86),dict(temp=81),dict(temp=77,ram=8<<30,free=1<<30),
                dict(temp=76,ram=8<<30,free=3<<30)
            ]
        ):
            monitor.wait(release,quiet)
        release.assert_called_once()

    def test_sdxl_trial_weights(self):
        rows = [[.7,0,-.2,1.3,.1],[.7,0,-.1,1.2,.4]]
        count = render_queue.copies(dict(action="run",key="anime",copies=2,trials=rows))
        names = [f"sdxl_{i}.safetensors" for i in range(5)]
        layers = [dict(file=f,strength=.3) for f in names]
        graphs = []
        def execute(proc,number,graph,report):
            graphs.append(list(graph.values()))
            return "test.png"
        with patch.multiple(run,runtime_ready=lambda:True,loras=lambda:names,room=quiet,
                            verify=lambda *a:True,machine=lambda:dict(vram=0,ram=0),
                            shutdown=quiet,start_worker=lambda *a:(None,1),execute=execute):
            run.process("anime",config(layers=layers,_trials=rows,_copies=count,seed=None),
                        [None],quiet,quiet)
        self.assertEqual(len(graphs),2)
        seeds = set()
        for nodes,row in zip(graphs,rows):
            weights = [n["inputs"]["strength_model"] for n in nodes if n["class_type"]=="LoraLoader"]
            self.assertEqual(weights,[v for v in row if v])
            seeds.add(next(n["inputs"]["seed"] for n in nodes if n["class_type"]=="KSampler"))
        self.assertEqual(len(seeds),1)
