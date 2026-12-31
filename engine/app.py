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
import lora_store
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
import model_library
import native_editor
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
                token = uuid.uuid4().hex
                if not c.execute(
                    "INSERT INTO trash_art SELECT ?,file,info,? FROM art WHERE file=?",
                    (token, version, name)
                ).rowcount:
                    raise ValueError("作品已不存在")
                c.execute("DELETE FROM art WHERE file=?", (name,))
                if not name.startswith("Mica_mix_"):
                    # Avoid reusing deleted output IDs still held by older projects.
                    c.execute("INSERT OR REPLACE INTO settings VALUES (?,?)",
                              ("removed/" + name, "1"))
                trash.mkdir(exist_ok=True)
                dest = trash / (token + "-" + name)
                if dest.exists() or not guidance.plain(dest, BASE):
                    raise ValueError("回收站文件名冲突")
                source.rename(dest)
                moved = dest
            return token
        except Exception:
            if moved and not source.exists():
                moved.rename(source)
            raise


def restore_art(token):
    if not isinstance(token, str) or not re.fullmatch("[a-f0-9]{32}", token):
        raise ValueError("请重新选择作品")
    with lock:
        if job["state"] == "busy":
            raise ValueError("请等当前任务完成后再恢复")
        moved = False
        try:
            with db() as c:
                c.execute("BEGIN IMMEDIATE")
                row = c.execute("SELECT file,info,version FROM trash_art WHERE token=?", (token,)).fetchone()
                if not row or not re.fullmatch(ARTNAME, row[0]):
                    raise ValueError("该作品已恢复或不存在")
                name, raw, version = row
                src = BASE / "trash" / (token + "-" + name)
                dest = BASE / "output" / name
                if not guidance.plain(src, BASE) or not guidance.plain(dest, BASE) or dest.exists():
                    raise ValueError("请检查目录或移走同名图片")
                stat = src.stat()
                if not src.is_file() or version != f"{stat.st_mtime_ns}-{stat.st_size}":
                    raise ValueError("回收站中的图片已变化")
                c.execute("INSERT INTO art VALUES (?,?)", (name, raw))
                c.execute("DELETE FROM trash_art WHERE token=?", (token,))
                c.execute("DELETE FROM settings WHERE key=?", ("removed/" + name,))
                src.rename(dest)
                moved = True
        except Exception:
            if moved and not src.exists():
                dest.rename(src)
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
    if data["key"] in ("anime", "krea"):
        cfg["_copies"] = render_queue.copies(data)
        if "trials" in data:
            cfg["_trials"] = data["trials"]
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
            c.execute("DELETE FROM art_inputs WHERE file=?", (name,))
            if paths and data["key"] in ("anime", "krea"):
                # Keep the actual ordered model inputs alongside their result. Use
                # the same content-addressed PNG store as editable projects.
                c.execute("SAVEPOINT input_copy")
                try:
                    images = [projects.upload(c, path.read_bytes()) for path in paths]
                    strokes = data.get("strokes", []) if mask else []
                    if strokes:
                        projects.validate_slot(c, dict(
                            recipe=dict(key=data["key"], shape=data["shape"]),
                            image=images[0], strokes=strokes))
                    c.execute("INSERT INTO art_inputs VALUES (?,?,?)",
                              (name, json.dumps(images), json.dumps(strokes)))
                    c.execute("RELEASE input_copy")
                except (ValueError, OSError, TypeError, sqlite3.Error):
                    # An attachment failure must not discard an already rendered PNG.
                    c.execute("ROLLBACK TO input_copy")
                    c.execute("RELEASE input_copy")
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
        conn.execute("""CREATE TABLE IF NOT EXISTS trash_art (
            token TEXT PRIMARY KEY, file TEXT UNIQUE NOT NULL, info TEXT NOT NULL,
            version TEXT NOT NULL)""")
        presets.prepare(conn)
        projects.prepare(conn)
        conn.execute(
            "CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)"
        )
        metrics.prepare(conn)
    for folder in guidance.FOLDERS.values():
        (MODELS / folder).mkdir(exist_ok=True, parents=True)


def gallery_page(data, count=48):
    cursor = data.get("before", 2**63 - 1)
    query = data.get("query", "")
    trash = data.get("trash") is True
    if type(cursor) is not int or not 0 < cursor < 2**63 or not isinstance(query, str) or len(query) > 2400:
        raise ValueError("作品查询参数无效")
    query = query.strip().casefold()
    sql = ("SELECT rowid,file,info,token FROM trash_art" if trash else
           "SELECT rowid,file,info,NULL FROM art")
    rows = []
    with db() as conn:
        for idx, name, raw, token in conn.execute(sql + " WHERE rowid < ? ORDER BY rowid DESC", (cursor,)):
            if not isinstance(name, str) or not re.fullmatch(ARTNAME, name):
                continue
            if trash and not re.fullmatch("[a-f0-9]{32}", token):
                continue
            try:
                info = json.loads(raw)
                if not isinstance(info, dict) or info.get("key") not in (*PACKS, "mix"):
                    continue
                if data.get("stars") and not info.get("star"):
                    continue
                if query:
                    key = info["key"]
                    label = "局部合成" if key == "mix" else PACKS[key]["title"]
                    guide = info.get("guide") or {}
                    fields = [name, label, key, info.get("prompt"), info.get("draft"),
                              guide.get("variant"), guide.get("checkpoint"), info.get("seed"),
                              "分块精修" if info.get("refine") else "",
                              "局部重绘" if info.get("masked") else "",
                              "光辉 SDXL" if key == "anime" else ""]
                    if query not in " ".join(str(x) for x in fields if x is not None).casefold():
                        continue
                path = BASE / "trash" / (token + "-" + name) if trash else BASE / "output" / name
                if not guidance.plain(path, BASE) or not path.is_file():
                    continue
                stat = path.stat()
                if count and len(rows) == count:
                    return dict(items=rows, before=last)
                last = idx
                entry = dict(info, file=name, previewVersion=f"{stat.st_mtime_ns}-{stat.st_size}")
                if trash:
                    entry["token"] = token
                rows.append(entry)
            except (OSError, ValueError, TypeError, AttributeError):
                continue
    return dict(items=rows, before=None)


def gallery(limit=True):
    # Status and quick-pick need recent images only. The gallery uses a separate cursor.
    return gallery_page({}, 24 if limit else None)["items"]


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


def release_vram(identifier):
    # Pause and cancel together so finishing this job cannot start the next worker.
    with lock:
        if (not identifier or job.get("id") != identifier or job.get("state") != "busy"
                or job.get("action") != "run"):
            raise ValueError("任务已变化，请刷新队列")
        queue.control("pause", None)
        stop.set()
        return snapshot()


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
        render_queue.copies(data)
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
                "default-src 'self'; connect-src 'self' blob:; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; frame-src http://127.0.0.1:*; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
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
            if path == "lora-store":
                return self.send(lora_store.catalog(MODELS))
            if path == "anime-score":
                spec=lora_store.PACKS["score"]
                src=MODELS / spec["file"]
                if not verify(spec,src,lambda *_:None):
                    raise ValueError("请先下载美学评分模型")
                return self.send(src.read_bytes(),"application/octet-stream")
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
            if re.fullmatch("trash/[0-9a-f]{32}-" + ARTNAME, path) and guidance.plain(BASE / path, BASE):
                with (BASE / path).open("rb") as image:
                    self.response_headers("image/png", os.fstat(image.fileno()).st_size)
                    shutil.copyfileobj(image, self.wfile)
                return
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
            if path == "checkpoint-import":
                from urllib.parse import unquote
                name = unquote(self.headers.get("X-File",""))
                if not guidance.valid(name) or size < 10 or name.casefold() == Path(PACKS["anime"]["files"][0]["file"]).name.casefold():
                    raise ValueError("请使用不同于内置模型的有效 .safetensors 文件名")
                room(size + 200000000)
                return self.send(model_library.receive(MODELS/"checkpoints",name,self.rfile,size,self.headers.get("X-Confirmed")=="1"))
            if path == "lora-import":
                from urllib.parse import unquote
                return self.send(lora_store.receive(MODELS,self.rfile,size,unquote(self.headers["X-File"])))
            limit = PNG_BYTES if path in {"stage", "project-image", "composite"} else 26000000
            if size < 0 or size > limit:
                raise ValueError("图片过大，请压缩后再试")
            raw = self.rfile.read(size)
            if path == "checkpoint-inspect":
                kind,reason = model_library.inspect_header(raw,int(self.headers.get("X-Size","0")))
                return self.send(dict(kind=kind,reason=reason))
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
            if path == "checkpoint-directory":
                with lock:
                    if job["state"]=="busy" or queue.waiting:
                        raise ValueError("请等待任务完成后再更换目录")
                    model_library.connect(BASE,data["path"])
                return self.send({"ok":True})
            if path == "lora-get":
                return self.send(lora_store.fetch(MODELS,data["name"]))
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
            if path == "gallery":
                return self.send(gallery_page(data))
            if path == "art-inputs":
                with db() as c:
                    row = c.execute("SELECT images,strokes FROM art_inputs JOIN art USING(file) WHERE file=?",
                                    (data.get("file"),)).fetchone()
                return self.send(dict(images=json.loads(row[0]), strokes=json.loads(row[1])) if row else {})
            if path == "remove-art":
                token = remove_art(data.get("file"), data.get("version"))
                return self.send(dict(token=token))
            if path == "restore-art":
                restore_art(data.get("token"))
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
            if path == "release-vram":
                return self.send(release_vram(data.get("id")))
            if path == "cancel":
                with lock:
                    if data.get("id") == job.get("id"):
                        stop.set()
                return self.send({})
            if path == "native-editor":
                return self.send(native_editor.open_editor())
            if path == "native-editor-stop":
                native_editor.close_editor()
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
                self.send({})
                if windows:
                    windows.close()
                else:
                    threading.Thread(target=self.server.shutdown).start()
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
                native_editor.close_editor()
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
