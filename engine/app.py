import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import base64
from contextlib import closing, contextmanager
import json
import os
import re
import secrets
import shutil
import sqlite3
import tempfile
import threading
import time
import traceback
import uuid
import desktop
from image_limits import MAX_STYLE_REFS, PNG_BYTES
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

import diagnose
import composite
import metrics
import maintenance
import render_queue
import presets
import projects
import guidance
import workflow
from catalog import hints, preview_bytes, sizes
from graph import PACKS, validate_tuning
from install import (
    ALL_PACKS,
    BASE,
    MODELS,
    ROOT,
    TAGGER,
    install,
    plan,
    preflight,
    present,
    room,
    runtime_ready,
    verify,
)
from run import compact_mode, loras, machine, process, validate_png

ARTNAME = r"Mica_(?:[0-9]+_|mix_[0-9a-f]{16})\.png"
KEY = secrets.token_hex(24)
UI = ROOT / "ui"
lock = threading.RLock()
stop = threading.Event()
job = {"state": "idle"}
worker = None
queue = render_queue.Queue()
staged = {}
check_report = None


def stage(raw):
    validate_png(raw)
    with lock:
        if job["state"] == "busy" and job.get("action") != "run":
            raise ValueError("正在执行维护任务")
        for k, (path, t) in list(staged.items()):
            if time.monotonic() - t > 1200:
                path.unlink(missing_ok=True)
                del staged[k]
        if len(staged) >= 24:
            raise ValueError("请等待暂存图片释放")
        room(len(raw) + 500000000)
        k = uuid.uuid4().hex
        path = BASE / "input" / ("mica-" + k + ".png")
        path.write_bytes(raw)
        staged[k] = (path, time.monotonic())
        return k


def clean():
    for path in (BASE / "input").glob("mica-*.png"):
        if re.fullmatch(r"mica-[a-f0-9]{32}\.png", path.name):
            path.unlink(missing_ok=True)


def export_workflow(data):
    ids = data.get("staged")
    if (
        not isinstance(ids, list)
        or not 1 <= len(ids) <= MAX_STYLE_REFS
        or any(not isinstance(i, str) for i in ids)
    ):
        raise ValueError("请重新选择导出图片")
    with lock:
        if len(set(ids)) != len(ids) or any(i not in staged for i in ids):
            raise ValueError("暂存图片已失效")
        paths = [staged.pop(i)[0] for i in ids]
    try:
        return workflow.package(data, [p.read_bytes() for p in paths])
    finally:
        for p in paths:
            p.unlink(missing_ok=True)


def remove_art(name, version):
    if not isinstance(name, str) or not re.fullmatch(ARTNAME, name):
        raise ValueError("作品名称无效")
    source = BASE / "output" / name
    trash = BASE / "trash"
    with lock:
        if job["state"] == "busy" and name in job.get("files", []):
            raise ValueError("请等本批任务结束后再删除")
        if not guidance.plain(source, BASE) or not guidance.plain(trash, BASE):
            raise ValueError("不能删除链接中的作品")
        if not source.is_file():
            raise ValueError("作品已不存在")
        moved = None
        try:
            with db() as c:
                c.execute("BEGIN IMMEDIATE")
                stat = source.stat()
                if version != f"{stat.st_mtime_ns}-{stat.st_size}":
                    raise ValueError("作品已变化，请刷新后重试")
                if not c.execute("DELETE FROM art WHERE file=?", (name,)).rowcount:
                    raise ValueError("作品已不存在")
                if not name.startswith("Mica_mix_"):
                    # Avoid reusing deleted output IDs still held by older projects.
                    c.execute("INSERT OR REPLACE INTO settings VALUES (?,?)",
                              ("removed/" + name, "1"))
                trash.mkdir(exist_ok=True)
                dest = trash / (uuid.uuid4().hex + "-" + name)
                source.rename(dest)
                moved = dest
        except Exception:
            if moved and not source.exists():
                moved.rename(source)
            raise


def star(name):
    with db() as c:
        row = c.execute("SELECT info FROM art WHERE file=?", (name,)).fetchone()
        if not row:
            raise ValueError("作品已不存在")
        info = json.loads(row[0])
        info["star"] = not info.get("star", False)
        c.execute("UPDATE art SET info=? WHERE file=?", (json.dumps(info), name))
        return info["star"]


def batch(data, ticket=None):
    ids = data.get("staged", [])
    mask_id = data.get("mask")
    if not isinstance(ids, list) or any(not isinstance(i, str) for i in ids):
        raise ValueError("请重新导入图片")
    if mask_id is not None and (
        not isinstance(mask_id, str)
        or len(ids) != 1
        or data["key"] not in ("anime", "krea")
        or data.get("image")
    ):
        raise ValueError("局部重绘需要一张参考图和一个选区")
    if data.get("image") and not ids:
        raw = base64.b64decode(data.pop("image"), validate=True)
        validate_png(raw)
        k = uuid.uuid4().hex
        path = BASE / "input" / ("mica-" + k + ".png")
        path.write_bytes(raw)
        staged[k] = (path, time.monotonic())
        ids = [k]
    all_ids = [*ids, mask_id] if mask_id is not None else ids
    if ticket is not None:
        paths = [ticket.inputs[k] for k in ids]
        mask = ticket.inputs[mask_id] if mask_id is not None else None
    else:
        with lock:
            if (
                len(ids) > 12
                or len(set(all_ids)) != len(all_ids)
                or any(i not in staged for i in all_ids)
            ):
                raise ValueError("请重新导入图片，每批最多 12 张")
            paths = [staged.pop(k)[0] for k in ids]
            mask = staged.pop(mask_id)[0] if mask_id is not None else None
    cfg = {
        k: data[k]
        for k in (
            "key",
            "prompt",
            "negative",
            "shape",
            "scale",
            "denoise",
            "seed",
            "lora",
            "strength",
            "layers",
            "experimental",
            "draft",
            "style",
            "lighting",
            "areas",
            "guide",
            "tuning",
            "refine",
        )
        if k in data
    }
    cfg["group"] = job["id"]
    if data.get("allowAdapter") is True:
        cfg["_allowAdapter"] = True

    def record(name, info):
        info = {k: v for k, v in info.items() if k != "_allowAdapter"}
        if mask:
            info = {k: v for k, v in info.items() if k != "_mask"}
            info["masked"] = True
        info["created"] = int(time.time())
        with db() as c:
            if c.execute("SELECT 1 FROM settings WHERE key=?", ("removed/" + name,)).fetchone():
                old = BASE / "output" / name
                number = int(name.split("_")[1])
                while True:
                    number += 1
                    name = f"Mica_{number:05d}_.png"
                    if not (old.parent / name).exists() and not c.execute(
                        "SELECT 1 FROM settings WHERE key=?", ("removed/" + name,)
                    ).fetchone():
                        break
                old.rename(old.parent / name)
            c.execute(
                "INSERT OR REPLACE INTO art VALUES (?,?)", (name, json.dumps(info))
            )
        with lock:
            job["files"] = [*job.get("files", []), name]

    try:
        origin = data.get("origin")
        if (
            len(paths) == 1
            and isinstance(origin, str)
            and re.fullmatch(ARTNAME, origin)
        ):
            with db() as c:
                if c.execute("SELECT 1 FROM art WHERE file=?", (origin,)).fetchone():
                    cfg["origin"] = origin
        if mask:
            for f in (paths[0], mask):
                if validate_png(f.read_bytes()) != data.get("shape"):
                    raise ValueError("选区和图片尺寸不一致，请重新选择")
            cfg["_mask"] = mask.name
        process(data["key"], cfg, paths or [None], tick, record)
    finally:
        if ticket is None:
            if mask:
                mask.unlink(missing_ok=True)
            for path in paths:
                path.unlink(missing_ok=True)
    return job["files"][0]


class Cancel(Exception):
    pass


@contextmanager
def db():
    # sqlite3 handles transactions on exit, but Windows needs the handle closed too.
    with closing(sqlite3.connect(BASE / "gallery.db")) as conn, conn:
        yield conn


def prepare():
    for folder in [MODELS / "loras", BASE / "input", BASE / "output"] + [
        MODELS / Path(f["file"]).parent for p in ALL_PACKS.values() for f in p["files"]
    ]:
        folder.mkdir(exist_ok=True, parents=True)
    with db() as conn:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS art (file TEXT PRIMARY KEY, info TEXT)"
        )
        presets.prepare(conn)
        projects.prepare(conn)
        conn.execute(
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        metrics.prepare(conn)
    for folder in guidance.FOLDERS.values():
        (MODELS / folder).mkdir(exist_ok=True, parents=True)


def gallery(limit=True):
    results = []
    with db() as conn:
        for name, raw in conn.execute("SELECT file,info FROM art ORDER BY rowid DESC"):
            if not isinstance(name, str) or not re.fullmatch(ARTNAME, name):
                continue
            path = BASE / "output" / name
            try:
                if path.is_symlink() or not path.is_file():
                    continue
                info = json.loads(raw)
                if not isinstance(info, dict) or info.get("key") not in (*PACKS, "mix"):
                    continue
                stat = path.stat()
                results.append(
                    dict(
                        info,
                        file=name,
                        previewVersion=f"{stat.st_mtime_ns}-{stat.st_size}",
                    )
                )
            except (OSError, ValueError, TypeError, RecursionError):
                continue
            if limit and len(results) >= 250:
                break
    return results


def activity():
    with db() as c:
        runs = metrics.recent(c)
    return dict(gallery=gallery(), runs=runs, disk=shutil.disk_usage(BASE).free)


def tick(label, done, total):
    if stop.is_set():
        raise Cancel()
    with lock:
        job.update(label=label, done=done, total=total)
        if "省显存重试" in label:
            job["retry"] = True


def device_check():
    global check_report
    check_report = None
    check_report = diagnose.check(tick)
    return check_report


def task(data, ticket=None):
    try:
        key = data["key"]
        if data["action"] == "check":
            report = device_check()
            result = {}
            message = (
                "CUDA 计算通过，部分节点缺失"
                if report["missing"]
                else "CUDA 计算和工作流节点检查通过"
            )
        elif data["action"] == "maintenance":
            result = dict(report=maintenance.maintain(data, tick))
            message = "本地检查完成，请查看逐项结果"
        elif data["action"] == "install":
            extra = data.get("withModel")
            room(preflight(key, extra))
            install(key, tick)
            if key == "runtime" and sys.platform == "win32":
                report = device_check()
                if extra in report["missing"]:
                    raise ValueError(
                        "引擎缺少所需节点，未下载模型。请在本机信息中查看。"
                    )
            if extra:
                tick("引擎已安装，准备所选模型", 0, 0)
                install(extra, tick)
            result = {}
            message = "文件已校验，安装完成"
        else:
            meter = metrics.Meter(machine, data)
            outcome = "error"
            try:
                with meter:
                    result = dict(file=batch(data, ticket))
                outcome = "success"
            except Cancel:
                outcome = "cancelled"
                raise
            finally:
                meter.store(
                    db, outcome, len(job.get("files", [])), bool(job.get("retry"))
                )
            message = f"已保存 {len(job['files'])} 张作品"
        with lock:
            finish(ticket, state="success", label=message, **result)
    except Cancel:
        with lock:
            message = {
                "install": "安装已取消，已下载的分段会在下次安装时检查",
                "check": "环境检测已取消",
                "maintenance": "维护已停止，已完成的导入或备份保留在 data 下",
            }.get(data["action"], "任务已取消，已完成的图片保留在作品页")
            finish(ticket, state="cancelled", label=message)
    except Exception as e:
        traceback.print_exc()
        with lock:
            finish(ticket, state="error", label=str(e)[:500] or type(e).__name__)


def snapshot():
    return dict(job, queue=queue.snapshot())


def finish(ticket, **result):
    job.update(**result)
    if ticket is not None:
        queue.finish(job)
        schedule()


def schedule():
    global worker
    if queue.closing or queue.active or not queue.waiting:
        return
    if queue.paused and queue.waiting[0].data["action"] == "run":
        return
    ticket = queue.active = queue.waiting.pop(0)
    data = ticket.data
    stop.clear()
    job.clear()
    job.update(
        state="busy",
        label="正在准备",
        action=data["action"],
        withModel=data.get("withModel"),
        key=data["key"],
        done=0,
        total=0,
        id=ticket.id,
    )
    worker = threading.Thread(target=task, args=(data, ticket))
    worker.start()


def control(data):
    with lock:
        queue.control(data.get("op"), data.get("id"))
        schedule()
        return snapshot()


def begin(data):
    with lock:
        if (job["state"] == "busy" or queue.waiting) and (
            data["action"] != "run" or job["state"] == "busy" and job["action"] != "run"
        ):
            raise ValueError("请等待当前任务完成")
        if (
            data["action"] not in ("install", "run", "check", "maintenance")
            or (data["action"] == "check" and data["key"] != "runtime")
            or data["key"] not in PACKS
            and not (
                data["action"] in ("install", "check", "maintenance")
                and (data["key"] == "runtime" or data["key"] in ALL_PACKS)
            )
        ):
            raise ValueError("不在允许清单内")
        if (
            data["action"] != "maintenance"
            and data["key"].startswith("krea")
            and data.get("experimental") is not True
        ):
            raise ValueError("Krea 默认未开启")
        if data.get("withModel") is not None and (
            data["action"] != "install"
            or data["key"] != "runtime"
            or data["withModel"] not in ("fast", "detail", "anime")
        ):
            raise ValueError("只可同时安装一个常用模型，实验模型需单独确认")
        if data["action"] == "run":
            if check_report and check_report.get("missing", {}).get(data["key"]):
                raise ValueError(
                    "当前引擎缺少这套工作流需要的节点，请修复引擎后重新检测。"
                )
            guide = guidance.validate(
                data.get("guide"),
                data["key"],
                data.get("staged") or data.get("image"),
                data.get("refine"),
            )
            if guide:
                guidance.require(
                    guide,
                    guidance.catalog(
                        BASE, Path(PACKS["anime"]["files"][0]["file"]).name
                    ),
                    data.get("allowAdapter"),
                )
                data = dict(data, guide=guide)
            validate_tuning(
                data["key"], data.get("tuning", {}), data.get("refine", False)
            )
        queue.available()
        if data["action"] != "run":
            if data.get("staged") or data.get("mask") or data.get("image"):
                raise ValueError("维护不接受图片输入")
        elif data.get("image"):
            if data.get("mask") or data.get("staged"):
                raise ValueError("请只选一种图片输入")
            data = data.copy()
            data["staged"] = [stage(base64.b64decode(data.pop("image"), validate=True))]
        ticket = render_queue.Ticket(data, staged)
        queue.waiting.append(ticket)
        schedule()
        return dict(snapshot(), accepted=ticket.id)


def status():
    files = loras()
    with db() as conn:
        runs = metrics.recent(conn)
        lang = conn.execute(
            "SELECT value FROM settings WHERE key='language'"
        ).fetchone()
    return dict(
        runs=runs,
        language=lang[0] if lang else "zh-CN",
        resources=guidance.catalog(BASE, Path(PACKS["anime"]["files"][0]["file"]).name),
        hardware=(hw := machine()),
        compact=compact_mode(hw),
        diagnostics=check_report,
        plans={k: plan(k) for k in (*ALL_PACKS, "runtime")},
        dark=(BASE / "theme.dark").exists(),
        pro=(BASE / "mode.pro").is_file(),
        runtime=runtime_ready(),
        loras=[x for x in files if Path(x).name.lower() != 'krea2_style_reference.safetensors'],
        loraSizes=sizes(MODELS / "loras", files),
        hints=hints(MODELS / "loras", files),
        gallery=gallery(),
        packs={
            key: dict(
                value, ready=all(present(f, MODELS / f["file"]) for f in value["files"])
            )
            for key, value in ALL_PACKS.items()
        },
    )


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, data, typ="application/json", code=200):
        body = (
            json.dumps(data, ensure_ascii=False).encode()
            if typ == "application/json"
            else data
        )
        self.response_headers(typ, len(body), code)
        self.wfile.write(body)

    def response_headers(self, typ, length, code=200):
        self.send_response(code)
        for header, value in [
            ("Content-Type", typ),
            ("Content-Length", str(length)),
            ("Cache-Control", "no-store"),
            ("Referrer-Policy", "no-referrer"),
            ("X-Content-Type-Options", "nosniff"),
            ("X-Frame-Options", "DENY"),
            (
                "Content-Security-Policy",
                "default-src 'self'; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
            ),
        ]:
            self.send_header(header, value)
        self.end_headers()

    def dispatch(self, post):
        host = "127.0.0.1:" + str(self.server.server_port)
        path = urlsplit(self.path).path.lstrip("/")
        if (
            self.headers.get("Host") != host
            or self.headers.get("Origin", "http://" + host) != "http://" + host
        ):
            return self.send({}, code=403)
        if not path:
            path = "index.html"
        static = {
            "tag-worker.js": "text/javascript",
            "ort.wasm.min.js": "text/javascript",
            "ort-wasm-simd-threaded.mjs": "text/javascript",
            "ort-wasm-simd-threaded.wasm": "application/wasm",
            "index.html": "text/html; charset=utf-8",
            "app.js": "text/javascript",
            "style.css": "text/css",
            "before.png": "image/png",
            "after.png": "image/png",
            "mark.svg": "image/svg+xml",
        }
        if not post and path in static:
            return self.send((UI / path).read_bytes(), static[path])
        if not secrets.compare_digest(self.headers.get("X-Mica", ""), KEY):
            return self.send({}, code=403)
        windows = getattr(self.server, "windows", None)
        if not post and path == "window":
            if windows is not None:
                return windows.attach(self)
            self.send_response(204)
            self.end_headers()
            return
        if post and path == "activate" and windows is not None:
            if not windows.activate(self.headers.get("X-IFS-Open") == "1"):
                return self.send({}, code=409)
            self.send_response(200)
            self.send_header("X-IFS-Owner", "1")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return
        if not post:
            if path in ("tagger/tags", "tagger/net"):
                f = TAGGER["files"][int(path == "tagger/tags")]
                src = MODELS / f["file"]
                if not verify(f, src, lambda *_: None):
                    return self.send({"error": "提词文件校验失败"}, code=400)
                return self.send(src.read_bytes(), "application/octet-stream")
            if path.startswith("batch/"):
                group = path[6:]
                if not re.fullmatch("[a-f0-9]{16}", group):
                    return self.send({}, code=400)
                names = [
                    r["file"]
                    for r in gallery(False)
                    if r.get("group") == group
                    and re.fullmatch(r"Mica_\d+_\.png", r["file"])
                ]
                if not 1 <= len(names) <= 12:
                    return self.send({}, code=404)
                with tempfile.TemporaryFile(dir=BASE) as tmp:
                    with zipfile.ZipFile(tmp, "w") as z:
                        for name in reversed(names):
                            z.write(BASE / "output" / name, name)
                    self.send_response(200)
                    self.send_header("Content-Type", "application/zip")
                    self.send_header("Cache-Control", "no-store")
                    self.send_header("Content-Length", str(tmp.tell()))
                    self.end_headers()
                    tmp.seek(0)
                    shutil.copyfileobj(tmp, self.wfile)
                return
            if path == "activity":
                return self.send(activity())
            if path == "state":
                return self.send(status())
            if path == "projects":
                with db() as c:
                    return self.send(projects.items(c))
            if re.fullmatch("project-image/[a-f0-9]{64}", path):
                with db() as c:
                    content = projects.image(c, path.split("/")[1])
                return self.send(content, "image/png")
            if path == "presets":
                with db() as c:
                    items = presets.list_all(c)
                return self.send(items)
            if path == "job":
                with lock:
                    state = snapshot()
                return self.send(state)
            if (
                re.fullmatch("output/" + ARTNAME, path)
                and not (BASE / path).is_symlink()
            ):
                with (BASE / path).open("rb") as image:
                    self.response_headers("image/png", os.fstat(image.fileno()).st_size)
                    shutil.copyfileobj(image, self.wfile)
                return
        else:
            size = int(self.headers.get("Content-Length", "0"))
            limit = PNG_BYTES if path in {"stage", "project-image", "composite"} else 26000000
            if size < 0 or size > limit:
                raise ValueError("图片过大，请压缩后再试")
            raw = self.rfile.read(size)
            if path == "composite":
                with lock:
                    if job["state"] == "busy":
                        raise ValueError("请等当前任务完成后再保存")
                    room(size + 10_000_000)
                    entry = composite.save(raw, BASE / "output", db)
                return self.send(entry)
            if path == "stage":
                return self.send({"id": stage(raw)})
            if path == "project-image":
                validate_png(raw)
                room(len(raw) * 2 + 10_000_000)
                with db() as c:
                    digest = projects.upload(c, raw)
                return self.send({"id": digest})
            data = json.loads(raw)
            if path == "projects":
                with db() as c:
                    answer = projects.action(c, data)
                return self.send(answer)
            if path == "preview":
                buf, typ = preview_bytes(MODELS / "loras", data.get("file"), loras())
                return self.send(buf, typ)
            if path == "workflow":
                return self.send(workflow.plan_graph(data))
            if path == "workflow-bundle":
                return self.send(export_workflow(data), "application/zip")
            if path in ("save-preset", "remove-preset"):
                with db() as c:
                    item = (presets.add if path == "save-preset" else presets.remove)(
                        c, data
                    )
                return self.send(item)
            if path == "language":
                lang = data.get("language")
                if lang not in ("zh-CN", "en", "ja"):
                    raise ValueError("语言不可用")
                with db() as c:
                    c.execute(
                        "INSERT OR REPLACE INTO settings VALUES('language',?)", (lang,)
                    )
                return self.send(dict(language=lang))
            if path == "import-workflows":
                if size > 524288:
                    raise ValueError("工作流包超过 512 KiB")
                with db() as c:
                    items = presets.import_pack(c, data)
                return self.send(items)
            if path == "mode":
                if type(data.get("pro")) is not bool:
                    raise ValueError("请选择极简版或专业版")
                marker = BASE / "mode.pro"
                if data["pro"]:
                    marker.touch()
                else:
                    marker.unlink(missing_ok=True)
                return self.send(dict(pro=marker.is_file()))
            if path == "theme":
                theme = BASE / "theme.dark"
                if data.get("dark") is True:
                    theme.touch()
                else:
                    theme.unlink(missing_ok=True)
                return self.send({})
            if path == "remove-art":
                remove_art(data.get("file"), data.get("version"))
                return self.send({})
            if path == "star":
                return self.send({"star": star(data["file"])})
            if path == "unstage":
                with lock:
                    for k in data["ids"]:
                        if k in staged:
                            staged.pop(k)[0].unlink(missing_ok=True)
                return self.send({})
            if path == "start":
                return self.send(begin(data))
            if path == "queue":
                return self.send(control(data))
            if path == "cancel":
                with lock:
                    if data.get("id") == job.get("id"):
                        stop.set()
                return self.send({})
            if path == "folder" and sys.platform == "win32":
                os.startfile(
                    str(
                        {
                            "models": MODELS,
                            "output": BASE / "output",
                            "loras": MODELS / "loras",
                            "checkpoints": MODELS / "checkpoints",
                        }[data["folder"]]
                    )
                )
                return self.send({})
            if path == "quit":
                with lock:
                    queue.closing = True
                    stop.set()
                if windows:
                    windows.close()
                else:
                    threading.Thread(target=self.server.shutdown).start()
                self.send({})
                return
        return self.send({}, code=404)

    def handle_req(self, post):
        try:
            self.dispatch(post)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            self.send({"error": str(e)}, code=400)

    def do_POST(self):
        self.handle_req(True)

    def do_GET(self):
        self.handle_req(False)


def main():
    headless = "--headless" in sys.argv
    managed = "--desktop" in sys.argv and not headless
    with desktop.ownership(BASE, headless) as publish:
        if publish is None:
            return
        prepare()
        clean()
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as http:
            url = f"http://127.0.0.1:{http.server_port}/#{KEY}"
            native = None
            if (
                managed
                and sys.platform == "win32"
                and (ROOT / "ImageFusion.exe").is_file()
            ):
                native = desktop.NativeWindow(ROOT, url)
            windows = http.windows = desktop.Windows(
                managed,
                lambda: desktop.launch_window(BASE, url, managed),
                lambda: desktop.launch_window(BASE, url, False),
                lambda: job["state"] == "busy" or bool(queue.waiting),
                native=native,
            )
            publish(url)
            print(url, flush=True)
            threading.Thread(target=windows.monitor, args=(http,), daemon=True).start()
            if not headless:
                windows.activate()
                print(
                    "Keep this window open. Use Exit in ImageFusion Studio or press Ctrl+C to stop."
                )
            try:
                http.serve_forever(poll_interval=0.15)
            except KeyboardInterrupt:
                pass
            finally:
                windows.close()
                with lock:
                    queue.closing = True
                    stop.set()
                if worker:
                    worker.join()
                clean()
            if windows.failed:
                raise RuntimeError("未能连接工作室窗口，请使用 Start.cmd。")


if __name__ == "__main__":
    main()
