"""Probe CUDA in a separate process without opening a user checkpoint."""

import json
import subprocess
import time
import install
import run
from graph import graph

CUDA_TEST = """
import json, torch
if not torch.cuda.is_available(): raise SystemExit(20)
x = torch.ones((128,128), device='cuda', dtype=torch.float16)
y = x @ x
torch.cuda.synchronize()
if y[0,0].item()!=128.0: raise SystemExit(21)
print(json.dumps(dict(torch=str(torch.__version__),cuda=str(torch.version.cuda),
 gpu=torch.cuda.get_device_name(0),sm='.'.join(map(str,torch.cuda.get_device_capability(0))))))
"""


def cuda(tick):
    tick("检查显卡与 PyTorch", 0, 0)
    path = install.BASE / "check.log"
    with path.open("wb") as log:
        proc = subprocess.Popen(
            [str(install.PY), "-s", "-c", CUDA_TEST],
            cwd=install.PORTABLE,
            stdout=log,
            stderr=log,
            creationflags=install.CREATE_FLAGS,
        )
        try:
            end = time.monotonic() + 100
            while proc.poll() is None:
                tick("正在测试 CUDA 计算", 0, 0)
                if time.monotonic() > end:
                    raise ValueError("CUDA 检测超时，请检查显卡驱动。")
                time.sleep(0.25)
        finally:
            run.shutdown(proc)
    if proc.returncode == 20:
        raise ValueError("PyTorch 没有找到可用的 NVIDIA 显卡，请检查驱动后重试。")
    if proc.returncode:
        raise ValueError("CUDA 计算失败，请检查显卡驱动。详情见 data/check.log。")
    with path.open("rb") as log:
        log.seek(max(0, log.seek(0, 2) - 4096))
        for line in reversed(log.read().splitlines()):
            try:
                obj = json.loads(line)
                fields = ("torch", "cuda", "gpu", "sm")
                if isinstance(obj, dict) and all(
                    isinstance(obj.get(k), str) for k in fields
                ):
                    return {k: obj[k][:100] for k in fields}
            except (ValueError, UnicodeError):
                pass
    raise ValueError("未获得可读的检测结果，请查看 data/check.log。")


def required_nodes():
    result = {}
    for key in ("fast", "detail", "anime", "krea"):
        nodes = set()
        for compact in (True, False):
            args = dict(
                seed=1,
                scale=1.5,
                shape=[768, 768],
                prompt="test",
                alpha=True,
                inputSize=[128, 128],
                compact=compact,
                layers=[dict(file="test.safetensors", strength=0.5)],
            )
            for img in (
                (None, "input.png")
                if key == "anime"
                else ((None,) if key == "krea" else ("input.png",))
            ):
                nodes.update(n["class_type"] for n in graph(key, args, img).values())
            if key == "anime":
                nodes.update(
                    n["class_type"]
                    for n in graph(
                        key,
                        dict(args, refine=True, inputSize=[512, 512], denoise=0.22),
                        "input.png",
                    ).values()
                )
                nodes.update(
                    n["class_type"]
                    for n in graph(
                        key, {**args, "_mask": "mask.png"}, "input.png"
                    ).values()
                )
        result[key] = nodes
    return result


def inspect_nodes(info):
    if not isinstance(info, dict):
        raise ValueError("无法读取本地引擎节点清单")
    failures = {}
    for key, items in required_nodes().items():
        missing = sorted(items - info.keys())
        if key == "krea" and "CLIPLoader" in info:
            types = (
                info["CLIPLoader"].get("input", {}).get("required", {}).get("type", [])
            )
            if not types or "krea2" not in types[0]:
                missing.append("CLIPLoader/krea2")
        if missing:
            failures[key] = missing
    return failures


def check(tick):
    if not install.runtime_ready():
        raise ValueError("请先安装本地引擎")
    report = cuda(tick)
    proc, n = run.start_worker(tick, False, run.compact_mode(run.machine()))
    try:
        tick("正在核对工作流节点", 0, 0)
        report["missing"] = inspect_nodes(run.api(n, "object_info", timeout=40))
        return report
    finally:
        run.shutdown(proc)
