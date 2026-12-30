"""Run a private, short-lived ComfyUI worker. One job, one process, no shared queues."""

import ctypes
import tiles
from image_limits import target
import guidance
import model_library
import json
import os
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import time
import uuid
from pathlib import Path
from urllib import error, request

from graph import PACKS, SCALES, STYLE_LORA, graph, weights_for
from image_limits import MAX_STYLE_REFS, input_size
from install import (
    BASE,
    COMFY,
    CREATE_FLAGS,
    MODELS,
    PORTABLE,
    PY,
    room,
    runtime_ready,
    verify,
)


def machine():
    out = {
        "gpu": "",
        "vram": 0,
        "vfree": 0,
        "ram": 0,
        "free": 0,
        "disk": shutil.disk_usage(BASE if BASE.exists() else BASE.parent).free,
        "windows": sys.platform == "win32",
    }
    if sys.platform == "win32":

        class Memory(ctypes.Structure):
            _fields_ = [("length", ctypes.c_uint32), ("load", ctypes.c_uint32)] + [
                (k, ctypes.c_uint64) for k in "abcdefg"
            ]

        m = Memory()
        m.length = ctypes.sizeof(m)
        if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m)):
            out.update(ram=m.a, free=m.b, commitFree=m.d)
        try:
            cmd = Path(os.environ["SystemRoot"]) / "System32/nvidia-smi.exe"
            if not cmd.is_file():
                cmd = (
                    Path(os.environ["ProgramFiles"])
                    / "NVIDIA Corporation/NVSMI/nvidia-smi.exe"
                )
            s = subprocess.check_output(
                [
                    str(cmd),
                    "--query-gpu=name,memory.total,memory.free,temperature.gpu,utilization.gpu",
                    "--format=csv,noheader,nounits",
                ],
                timeout=5,
                creationflags=CREATE_FLAGS,
                stderr=subprocess.DEVNULL,
            ).decode(errors="replace")
            name, size, free, temp, use = s.splitlines()[0].split(",")
            out.update(gpu=name, vram=int(size) * 1048576, vfree=int(free) * 1048576)
            if temp.strip().isdigit():
                out["temp"] = int(temp)
            if use.strip().isdigit():
                out["gpuLoad"] = int(use)
        except (IndexError, ValueError, subprocess.SubprocessError, OSError):
            pass
    return out


def compact_mode(stats):
    gib = 1 << 30
    return bool(
        (stats.get("vram") and (stats["vram"] <= 8.5 * gib or stats["vfree"] < 6 * gib))
        or (stats.get("ram") and (stats["ram"] <= 17 * gib or stats["free"] < 6 * gib))
    )


def loras():
    return sorted(
        str(p.relative_to(MODELS / "loras"))
        for p in (MODELS / "loras").rglob("*.safetensors")
        if p.is_file()
        and p.name.lower() != STYLE_LORA
        and not p.is_symlink()
        and p.resolve().is_relative_to((MODELS / "loras").resolve())
    )


def validate_png(data):
    if len(data) < 33 or data[:16] != b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR":
        raise ValueError("请使用 PNG 图片")
    w, h = struct.unpack(">II", data[16:24])
    input_size([w, h])
    if b"acTL" in data[: data.find(b"IDAT")]:
        raise ValueError("暂不支持动态图片")
    return [w, h]


def port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def worker_cmd(number):
    return [
        str(PY),
        "-s",
        str(COMFY),
        "--listen",
        "127.0.0.1",
        "--port",
        str(number),
        "--base-directory",
        str(BASE),
        "--disable-all-custom-nodes",
        "--disable-auto-launch",
        "--offline",
        "--disable-metadata",
        "--cache-none",
        "--reserve-vram",
        "0.8",
        "--lowvram",
    ]


def api(number, path, payload=None, timeout=8):
    req = request.Request(
        f"http://127.0.0.1:{number}/api/" + path,
        json.dumps(payload).encode() if payload is not None else None,
        {"Content-Type": "application/json"},
    )
    try:
        with request.build_opener(request.ProxyHandler({})).open(
            req, timeout=timeout
        ) as res:
            return json.load(res)
    except error.HTTPError as e:
        raise ValueError(
            "推理接口拒绝任务 " + e.read(470).decode(errors="replace")
        ) from e


class MemoryLimit(Exception):
    pass


def risk(key, stats):
    if stats.get("commitFree") is not None and stats["commitFree"] < 1 << 30:
        raise ValueError("系统可提交的内存不足 1 GiB，请先关闭占内存的应用。")
    if stats["ram"] and stats["free"] < (4 if key == "krea" else 2) * 1024**3:
        raise ValueError("可用内存不足，请关闭其他应用再试")
    if stats["vram"] and stats["vfree"] < 1024**3:
        raise ValueError("剩余显存不足 1 GiB")


def shutdown(proc):
    if proc is not None and proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=6)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def engine_exited(proc):
    code = proc.poll()
    if code is not None and code & 0xFFFFFFFF in (0xC0000017, 0xC000012D):
        return ValueError(
            "Windows 无法继续分配内存，请关闭其他程序，再降低尺寸或减少 LoRA。"
        )
    return ValueError(
        "本地引擎已退出。请检查可用内存，或在设置中检测运行环境。详情见 data/engine.log。"
    )


def read_history(proc, number, pid, tick):
    # Retry reads only. Reposting a job could generate multiple copies.
    since = time.monotonic()
    while True:
        try:
            return api(number, "history/" + pid, timeout=2).get(pid)
        except OSError as exc:
            if proc.poll() is not None:
                raise engine_exited(proc) from exc
            elapsed = int(time.monotonic()-since)
            tick(f"引擎进程存活 · 心跳失联 {elapsed} 秒，正在重连，可取消", 0, 0)
            time.sleep(.5)


class ResourcePause(Exception):
    pass


class Monitor:
    def __init__(self, tick):
        self.start = time.monotonic()
        self.sampled = -10
        self.tick = tick
        self.hw = {}

    def update(self):
        if time.monotonic() - self.sampled >= 4:
            self.hw = machine()
            self.sampled = time.monotonic()

    def report(self, label, done, total):
        self.update()
        seconds = int(time.monotonic() - self.start)
        tags = [label, f"{seconds//3600}:{seconds//60%60:02}:{seconds%60:02}"]
        for key, free, name in [("vram","vfree","显存"),("ram","free","内存")]:
            if self.hw.get(key):
                tags.append(f"{name} {(self.hw[key]-self.hw[free])/2**30:.1f}/{self.hw[key]/2**30:.0f}G")
        if "temp" in self.hw:
            tags.append(f'{self.hw["temp"]}°C')
        if "gpuLoad" in self.hw:
            tags.append(f'GPU {self.hw["gpuLoad"]}%')
        self.tick(" · ".join(tags), done, total)

    def pressure(self, paused=False):
        self.update()
        h = self.hw
        if h.get("temp", 0) >= (80 if paused else 85):
            return "等待显卡降温"
        floor = (2 if paused else 1) * 2**30
        if (h.get("ram") and h["free"] < floor) or h.get("commitFree", 2**40) < floor:
            return "等待可用内存恢复"
        return ""

    def wait(self, release, progress):
        reason = self.pressure()
        if reason:
            release()
        while reason:
            progress("已暂停 · " + reason, 0, 0)
            time.sleep(.5)
            reason = self.pressure(True)


def launch_options(number, rescue, compact):
    args = worker_cmd(number)
    if model_library.external(BASE):
        args += ["--extra-model-paths-config", str(BASE / model_library.EXTERNAL)]
    if compact or rescue:
        args += ["--disable-pinned-memory", "--disable-async-offload"]
        if not rescue:
            args += ["--vram-headroom", "0.6"]
    if rescue:
        if "--lowvram" in args:
            args.remove("--lowvram")
        args += ["--novram", "--cpu-vae", "--disable-dynamic-vram"]
    return args


def start_worker(tick, rescue, compact=False, adapter=False):
    number = port()
    args = launch_options(number, rescue, compact)
    if adapter:
        args += ["--whitelist-custom-nodes", guidance.PLUGIN]
    with (BASE / "engine.log").open("ab" if rescue else "wb") as log:
        proc = subprocess.Popen(
            args, cwd=PORTABLE, stdout=log, stderr=log, creationflags=CREATE_FLAGS
        )
    try:
        for _ in range(600):
            if proc.poll() is not None:
                raise ValueError("启动失败，请检查显卡驱动和 data/engine.log")
            tick("正在启动本地引擎", 0, 0)
            try:
                api(number, "system_stats", timeout=2)
                return proc, number
            except OSError:
                time.sleep(0.4)
        raise ValueError("引擎启动超时")
    except BaseException:
        shutdown(proc)
        raise


def process(key, job, inputs, tick, record):
    if not runtime_ready():
        raise ValueError("请先安装本地引擎")
    if key == "krea" and job.get("experimental") is not True:
        raise ValueError("Krea 默认关闭")
    if not 1 <= len(inputs) <= 12:
        raise ValueError("每批最多 12 张")
    guide = guidance.validate(job.get("guide"), key, inputs[0], job.get("refine"))
    if len(inputs) > 1 and key not in SCALES:
        if not guidance.supports_group(key, guide) or len(inputs) > MAX_STYLE_REFS or not all(inputs):
            raise ValueError("多图需要画风参考或 IP-Adapter，最多六张")
        for extra in inputs[1:]:
            validate_png(extra.read_bytes())
        job = dict(job, _refs=[extra.name for extra in inputs[1:]], styleCount=len(inputs))
        inputs = inputs[:1]
    if guide:
        guidance.require(
            guide,
            guidance.catalog(BASE, Path(PACKS["anime"]["files"][0]["file"]).name),
            job.get("_allowAdapter"),
        )
    local = set(loras())
    for layer in job.get("layers", []):
        if layer["file"] not in local:
            raise ValueError("未找到所选 LoRA，请刷新列表")
    if job.get("lora") and job["lora"] not in local:
        raise ValueError("未找到所选 LoRA")
    room(1000000000)
    configs = []
    job = dict(job)
    count = job.pop("_copies", 1)
    if type(count) is not int or not 1 <= count <= (12 if key == "krea" or (key == "anime" and "_trials" in job) else 1):
        raise ValueError("出图数量无效")
    trials = job.pop("_trials", None)
    if trials is not None:
        if (key not in ("anime", "krea") or not isinstance(trials,list) or len(trials)!=count
            or not job.get("layers") or any(not isinstance(row,list) or len(row)!=len(job["layers"])
            or any(type(x) not in (float,int) or not -2<=x<=2 for x in row) for row in trials)):
            raise ValueError("无效的 LoRA 试画参数")
        if job.get("seed") is None:
            job["seed"]=secrets.randbits(43)
    inputs = inputs * count
    for i, f in enumerate(inputs):
        cfg = dict(job)
        if count > 1 and cfg.get("seed") is not None:
            if type(cfg["seed"]) is not int or not 0 <= cfg["seed"] < 2**53:
                raise ValueError("种子超出范围")
            if trials is None:
                cfg["seed"] = (cfg["seed"] + i) % 2**53
        if trials is not None:
            cfg["layers"]=[dict(l,strength=v) for l,v in zip(job["layers"],trials[i])]
        if f:
            raw = f.read_bytes()
            cfg["inputSize"] = validate_png(raw)
            cfg["alpha"] = raw[25] in (4, 6)
            del raw
        if cfg.get("seed") is None:
            cfg["seed"] = secrets.randbits(43)
        graph(key, cfg, f.name if f else None)
        configs.append(cfg)
    stats = machine()
    monitor = Monitor(tick)
    if key not in SCALES:
        risk(key, stats)
    compact = compact_mode(stats)
    for spec in weights_for(key, guide):
        if not verify(spec, MODELS / spec["file"], tick):
            raise ValueError("模型缺失或校验失败 · " + spec["file"])
    proc = None
    rescue = False
    try:
        for i, (f, cfg) in enumerate(zip(inputs, configs)):
            started = time.monotonic()
            cfg["compact"] = compact

            def report(label, n, total):
                prefix = (f"{i + 1}/{len(inputs)} · " if len(inputs) > 1 else "") + (
                    "省显存重试 · " if rescue else "轻量 · " if compact else ""
                )
                monitor.report(prefix + label, n, total)

            room(200000000)

            def release():
                nonlocal proc
                shutdown(proc)
                proc = None

            def render_tile(tile, progress, extent):
                nonlocal proc, number, rescue
                input_size = validate_png(tile.read_bytes())

                def guarded_progress(label, done, total):
                    progress(label, done, total)
                    if monitor.pressure():
                        raise ResourcePause()

                while True:
                    monitor.wait(release, progress)
                    if proc is None:
                        proc, number = start_worker(progress, rescue, True)
                    params = dict(cfg, scale=1 if key=="detail" else 4, inputSize=input_size,
                                  alpha=False, compact=True, rescue=rescue)
                    workflow = graph(key, params, tile.name, tile_extent=extent)
                    try:
                        return execute(proc, number, workflow, guarded_progress)
                    except ResourcePause:
                        low_memory = monitor.pressure() == "等待可用内存恢复"
                        # A running GPU kernel cannot be suspended safely. Keep the
                        # committed tiles and resubmit just this crop after cooldown.
                        release()
                        rescue = True
                        monitor.wait(release, progress)
                        if low_memory:
                            raise MemoryLimit("可用内存不足")
                        continue
                    except MemoryLimit:
                        release()
                        rescue = True
                        raise

            def run_blocks():
                name, cache = tiles.enhance(key, f, cfg, job.get("seed"), render_tile,
                                            MemoryLimit, report, lambda tick: monitor.wait(release, tick))
                cfg["seconds"] = round(time.monotonic()-started,1)
                record(name, cfg)
                shutil.rmtree(cache, ignore_errors=True)

            if key in SCALES:
                monitor.wait(release, report)
                w, h = target(key, cfg["inputSize"], cfg["scale"])
                if w*h > 4_194_304 or max(w,h)>4096 or (cfg["scale"] >= 8 and max(w,h)>1024) or (key=="fast" and
                        cfg["inputSize"][0]*cfg["inputSize"][1] > 2_097_152):
                    run_blocks()
                    continue
            while True:
                if proc is None:
                    proc, number = (
                        start_worker(report, rescue, compact, True)
                        if "adapter" in guide
                        else start_worker(report, rescue, compact)
                    )
                    if guide or key == "krea" and (f or cfg.get("tuning", {}).get("expand")):
                        expected = {
                            n["class_type"]
                            for n in graph(key, cfg, f.name if f else None).values()
                        }
                        unavailable = expected - set(
                            api(number, "object_info", timeout=40)
                        )
                        if "TextGenerateV2" in unavailable:
                            raise ValueError("当前引擎缺少提示词扩写节点 TextGenerateV2，请关闭「提示词增强」后重试，或更新引擎")
                        if unavailable:
                            raise ValueError(
                                "当前引擎缺少节点 · " + ", ".join(sorted(unavailable))
                            )
                cfg["rescue"] = rescue
                g = graph(key, cfg, f.name if f else None)
                try:
                    name = execute(proc, number, g, report)
                    cfg["seconds"] = round(time.monotonic() - started, 1)
                    record(name, {k: v for k, v in cfg.items() if k != "_refs"})
                    break
                except MemoryLimit:
                    shutdown(proc)
                    proc = None
                    if rescue and key in SCALES and max(w,h)>512:
                        run_blocks()
                        break
                    if rescue:
                        raise ValueError(
                            "省显存重试仍超限，请缩小图片。已保存完成的作品。"
                        )
                    rescue = True
                    report("释放显存，按原模型重试一次", 0, 0)
                    if key not in SCALES:
                        risk(key, machine())
    finally:
        shutdown(proc)


def execute(proc, number, g, tick):
    tick("提交工作流", 0, 0)
    cid = uuid.uuid4().hex
    ws = None
    sys.path.insert(
        0, str(Path(__file__).parent / "vendor/websocket_client-1.8.0-py3-none-any.whl")
    )
    try:
        import websocket

        ws = websocket.create_connection(
            f"ws://127.0.0.1:{number}/api/ws?clientId={cid}",
            timeout=0.7,
            http_no_proxy=["127.0.0.1"],
            suppress_origin=True,
        )
    except Exception:
        pass
    finally:
        sys.path.pop(0)
    try:
        try:
            pid = api(number, "prompt", {"prompt": g, "client_id": cid}, timeout=35)[
                "prompt_id"
            ]
        except OSError as exc:
            if proc.poll() is not None:
                raise engine_exited(proc) from exc
            raise ValueError("任务提交失败，请在设置中检查本地引擎。") from exc
        last = 0
        stage = "正在处理"
        n = total = 0
        sampler_count = sum(item["class_type"] == "KSampler" for item in g.values())
        sampling = []
        changed = time.monotonic()
        previous = None
        checked = 0
        missing = 0
        while True:
            if proc.poll() is not None:
                raise engine_exited(proc)
            if ws:
                try:
                    event = ws.recv()
                    if isinstance(event, str) and event:
                        msg = json.loads(event)
                        info = msg.get("data", {})
                        if info.get("prompt_id") == pid:
                            if msg["type"] == "executing":
                                kind = g.get(str(info.get("node")), {}).get(
                                    "class_type", ""
                                )
                                stage = {
                                    "KSampler": "采样",
                                    "ImageUpscaleWithModel": "分块放大",
                                    "VAEDecode": "解码",
                                    "VAEDecodeTiled": "分块解码",
                                    "VAEEncode": "编码",
                                    "VAEEncodeTiled": "分块编码",
                                    "LatentCrop": "提取分块",
                                    "LatentComposite": "融合交界",
                                    "ColorTransfer": "匹配原图配色",
                                    "SaveImage": "保存",
                                    "SeedVR2PostProcessing": "配色校正",
                                    "LoraLoader": "载入 LoRA",
                                    "CLIPTextEncode": "理解提示词",
                                }.get(kind, "正在处理")
                                if kind == "KSampler" and sampler_count > 1:
                                    if info["node"] not in sampling:
                                        sampling.append(info["node"])
                                    stage = f"分块精修 {len(sampling)}/{sampler_count}"
                                n = total = 0
                            elif msg["type"] == "progress":
                                n = info.get("value", 0)
                                total = info.get("max", 0)
                except Exception as e:
                    if "timeout" not in type(e).__name__.lower():
                        ws.close()
                        ws = None
            else:
                time.sleep(0.7)
            if (stage,n,total) != previous:
                changed = time.monotonic()
                previous = stage,n,total
            idle = int(time.monotonic() - changed)
            label = f"{stage} {n}/{total}" if total else stage
            if idle >= 120:
                label += f" · 引擎在线，{idle//60} 分钟无进度"
            tick(label,n,total)
            if time.monotonic() - last < 0.6:
                continue
            last = time.monotonic()
            r = read_history(proc, number, pid, tick)
            if not r:
                # A live API with no matching queue entry or history may have
                # restarted. Confirm twice to tolerate the completion race.
                if idle >= 120 and last - checked >= 15:
                    checked = last
                    try:
                        state = api(number, "queue", timeout=2)
                        running = state["queue_running"] + state["queue_pending"]
                        found = any(len(row)>1 and row[1]==pid for row in running)
                        missing = 0 if found else missing+1
                    except (OSError, KeyError, ValueError, TypeError):
                        missing = 0
                    if missing >= 2 and not read_history(proc, number, pid, tick):
                        raise ValueError("本地引擎已丢失当前任务，请重试。已完成的分块会自动复用。")
                continue
            if r["status"]["status_str"] != "success":
                info = next(
                    (
                        v
                        for t, v in r["status"].get("messages", [])
                        if t == "execution_error"
                    ),
                    {},
                )
                reason = info.get("exception_message", "执行中断")
                if any(
                    t in reason.lower()
                    for t in (
                        "winerror 1455",
                        "paging file",
                        "页面文件",
                        "defaultcpuallocator",
                    )
                ):
                    raise ValueError(
                        "系统内存不足，请先关闭其他应用，再降低尺寸或减少 LoRA。"
                    )
                if any(
                    t in (info.get("exception_type", "") + " " + reason).lower()
                    for t in [
                        "out of memory",
                        "outofmemoryerror",
                        "cudaerrormemoryallocation",
                        "allocation on device",
                        "not enough memory",
                        "not enough gpu memory",
                    ]
                ):
                    raise MemoryLimit(reason)
                raise ValueError("推理失败 · " + reason[:270])
            name = next(
                v["images"][0]["filename"]
                for v in r["outputs"].values()
                if v.get("images")
            )
            if (
                not re.fullmatch(r"Mica_\d+_\.png", name)
                or not (BASE / "output" / name).is_file()
            ):
                raise ValueError("未找到有效的推理结果")
            return name
    finally:
        if ws:
            ws.close(timeout=0.5)
