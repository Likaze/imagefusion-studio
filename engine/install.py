"""Install only requested, hash-pinned artifacts. No repository snapshots, no model fallback."""

import hashlib
import re
from urllib.error import HTTPError, URLError
from http.client import IncompleteRead
import json
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.request import Request, urlopen

from graph import PACKS, KREA_PACKS

TAGGER = json.loads(Path(__file__).with_name("tagger.json").read_text(encoding="utf-8"))
ALL_PACKS = {**PACKS, **KREA_PACKS, "tagger": TAGGER}

ROOT = Path(__file__).resolve().parent.parent
BASE = ROOT / "data"
MODELS = BASE / "models"
CACHE = BASE / "downloads"
PORTABLE = BASE / "runtime" / "ComfyUI_windows_portable"
COMFY = PORTABLE / "ComfyUI" / "main.py"
PY = PORTABLE / "python_embeded" / "python.exe"
CREATE_FLAGS = getattr(subprocess, "CREATE_NO_WINDOW", 0)
ARCHIVE = dict(
    file="ComfyUI_windows_portable_nvidia.7z",
    size=1970315900,
    url="https://github.com/Comfy-Org/ComfyUI/releases/download/v0.50.0/ComfyUI_windows_portable_nvidia.7z",
    sha256="ee186ed7678eba4ce4afde6c1d4c0ff8eff708043fa7bf926c2bdb28e7b59f1d",
)
UNPACK = dict(
    file="7zr.exe",
    size=600064,
    url="https://github.com/ip7z/7zip/releases/download/26.06/7zr.exe",
    sha256="e80db2dad715a6c5adabe292d31ed54e11f4e9b99ca349827b50573b175891bc",
)


def present(item, path):
    return path.is_file() and (not item["size"] or path.stat().st_size == item["size"])


def verify(item, path, tick):
    if not present(item, path):
        return False
    h = hashlib.sha256()
    total = path.stat().st_size
    with path.open("rb") as src:
        while block := src.read(8 * 1024 * 1024):
            h.update(block)
            tick("校验 " + Path(item["file"]).name, src.tell(), total)
    return h.hexdigest() == item["sha256"]


CHUNK = 64 * 1024 * 1024
ENGINE_RESERVE = 13_000_000_000 - ARCHIVE["size"] - UNPACK["size"]
MODEL_RESERVE = 500_000_000


def pending(item, dest):
    tmp = dest.with_suffix(dest.suffix + ".part")
    saved = 0
    state = "new"
    if dest.is_symlink() or tmp.is_symlink():
        state = "conflict"
    elif dest.exists():
        if present(item, dest):
            saved = item["size"]
            state = "found"
        else:
            state = "conflict"
    elif tmp.is_file() and 0 < tmp.stat().st_size <= item["size"]:
        saved = tmp.stat().st_size
        state = "pending"
    return dict(file=item["file"], size=item["size"], saved=saved, state=state)


def plan(key):
    runtime = key == "runtime"
    if runtime:
        items = (
            []
            if runtime_ready()
            else [pending(f, CACHE / f["file"]) for f in (ARCHIVE, UNPACK)]
        )
    else:
        items = [pending(f, MODELS / f["file"]) for f in ALL_PACKS[key]["files"]]
    need = sum(f["size"] - f["saved"] for f in items)
    partial = sum(f["saved"] for f in items if f["state"] == "pending")
    overhead = (
        (ENGINE_RESERVE if items else 0) if runtime else (MODEL_RESERVE if need else 0)
    )
    problem = ""
    if runtime and items and PORTABLE.exists():
        problem = "本地引擎文件不完整，请先移出 data/runtime 后重试。"
    elif runtime and items and len(str(BASE)) > 82:
        problem = "安装路径过长，请移到 D:\\ImageFusion 等较短路径。"
    for entry in items:
        if entry["state"] == "conflict":
            problem = (
                Path(entry["file"]).name + " 与清单不符。请移走同名文件后重新检查。"
            )
            break
    return dict(
        files=items,
        download=need,
        resume=partial,
        required=need + overhead,
        problem=problem,
    )


def preflight(key, extra=None):
    plans = [plan(key)] + ([plan(extra)] if extra else [])
    for p in plans:
        if p["problem"]:
            raise ValueError(p["problem"])
    need = sum(p["required"] for p in plans)
    if extra and plans[0]["required"] and plans[1]["download"]:
        need -= MODEL_RESERVE
    return need


def _piece(item, tmp, pos, tick):
    label = Path(item["file"]).name
    expected = item["size"]
    tick("连接下载源 · " + label, pos, expected)
    headers = {"User-Agent": "ImageFusionStudio/2.1.4", "Accept-Encoding": "identity"}
    if expected > CHUNK:
        headers["Range"] = f"bytes={pos}-{min(pos + CHUNK, expected) - 1}"
    elif pos:
        headers["Range"] = f"bytes={pos}-"
    with urlopen(Request(item["url"], headers=headers), timeout=45) as response:
        if not response.url.startswith("https://"):
            raise ValueError("下载源需要 HTTPS")
        limit = expected
        if response.status == 206:
            match = re.fullmatch(
                r"bytes (\d+)-(\d+)/(\d+)", response.headers.get("Content-Range", "")
            )
            if not match:
                raise ValueError("服务器返回的续传范围无效")
            start, end, total = map(int, match.groups())
            if start != pos or total != expected or not pos <= end < expected:
                raise ValueError("服务器返回的续传位置不匹配")
            limit = end + 1
        elif response.status == 200:
            # A server may legally ignore a Range request.
            pos = 0
        else:
            raise ValueError("无法获取文件")
        size = int(response.headers.get("Content-Length", 0))
        if size and size + pos != limit:
            raise ValueError("下载源的文件大小不符，已停止")
        with tmp.open("ab" if pos else "wb") as stream:
            while block := response.read(1024 * 1024):
                pos += len(block)
                if pos > limit:
                    raise ValueError("下载大小超限")
                stream.write(block)
                tick("下载 " + label, pos, expected)
    if pos != limit:
        raise ConnectionError("未收到完整文件")
    return pos


def download(item, dest, tick):
    label = dest.name
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    if dest.is_symlink() or tmp.is_symlink():
        raise ValueError("下载文件不能为链接")
    if dest.exists():
        if verify(item, dest, tick):
            return
        raise ValueError(f"{label} 与锁定版本不符。请先移走同名文件，原文件未被覆盖。")
    expected = item["size"]
    pos = tmp.stat().st_size if tmp.is_file() else 0
    if pos > expected:
        tmp.unlink()
        pos = 0
    attempts = 0
    while pos < expected:
        try:
            pos = _piece(item, tmp, pos, tick)
            attempts = 0
            continue
        except HTTPError as exc:
            exc.close()
            if exc.code not in (408, 425, 429, 500, 502, 503, 504):
                raise ValueError(
                    f"下载源返回 HTTP {exc.code}，请核对网络或手动放入 {label}"
                ) from exc
        except (URLError, ConnectionError, TimeoutError, IncompleteRead):
            pass
        pos = tmp.stat().st_size if tmp.is_file() else 0
        attempts += 1
        if attempts > 3:
            raise ValueError("连接中断，进度已保留。请联网后继续下载。")
        for _ in range(attempts * 4):
            tick(f"准备重连 {attempts}/3 · {label}", pos, expected)
            time.sleep(0.25)
    if not verify(item, tmp, tick):
        tmp.unlink(missing_ok=True)
        raise ValueError("SHA-256 不符，已丢弃错误文件。不会切换到其他模型。")
    if dest.exists() or dest.is_symlink():
        raise ValueError("出现同名文件，已保留下载进度。请移走同名文件后重试。")
    tmp.replace(dest)


def runtime_ready():
    return PY.is_file() and COMFY.is_file()


def room(required):
    if shutil.disk_usage(BASE).free < required:
        raise ValueError(f"磁盘空间不足，建议至少留出 {required / 1e9:.1f} GB")


def install_engine(tick):
    if sys.platform != "win32":
        raise ValueError("自动部署仅适用于 Windows x64")
    if runtime_ready():
        return
    if len(str(BASE)) > 82:
        raise ValueError("请将整个 ImageFusion 文件夹移动到较短路径，例如 D:\\ImageFusion")
    room(preflight("runtime"))
    exe, archive = [CACHE / x["file"] for x in (UNPACK, ARCHIVE)]
    for item, dst in [(UNPACK, exe), (ARCHIVE, archive)]:
        download(item, dst, tick)
    staging = BASE / "unpacking"
    staging.mkdir(exist_ok=True)
    tick("正在解压本地引擎，请稍候", 0, 0)
    with (BASE / "install.log").open("wb") as log:
        proc = subprocess.Popen(
            [str(exe), "x", "-y", "-aoa", str(archive), "-o" + str(staging)],
            stdout=log,
            stderr=log,
            creationflags=CREATE_FLAGS,
        )
        try:
            while proc.poll() is None:
                tick("正在解压本地引擎，请稍候", 0, 0)
                time.sleep(0.5)
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()
    package = staging / PORTABLE.name
    if (
        proc.returncode
        or not (package / "ComfyUI/main.py").is_file()
        or not (package / "python_embeded/python.exe").is_file()
    ):
        raise ValueError("引擎解压失败，请检查 data/install.log 和磁盘空间")
    PORTABLE.parent.mkdir(exist_ok=True)
    if PORTABLE.exists():
        raise ValueError("已存在不完整的运行环境，请将 data/runtime 移出后重试")
    package.rename(PORTABLE)
    archive.unlink(missing_ok=True)


def install(key, tick):
    if key == "runtime":
        return install_engine(tick)
    files = ALL_PACKS[key]["files"]
    room(preflight(key))
    for item in files:
        download(item, MODELS / item["file"], tick)
