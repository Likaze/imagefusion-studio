"""Offline maintenance. Only the bundled manifest chooses names or destinations."""

import hashlib
import os
from pathlib import Path
import stat
import tempfile

import install as env


def plain(path):
    for node in (path, *path.parents):
        try:
            info = node.lstat()
        except FileNotFoundError:
            continue
        if (
            stat.S_ISLNK(info.st_mode)
            or getattr(info, "st_file_attributes", 0)
            & stat.FILE_ATTRIBUTE_REPARSE_POINT
        ):
            return False
    return True


def source_root(value):
    if not isinstance(value, str) or len(value) > 500 or "\0" in value:
        raise ValueError("路径无效")
    value = value.strip().strip('"')
    root = Path(value) if value else env.PORTABLE / "ComfyUI" / "models"
    if (
        not root.is_absolute()
        or ".." in root.parts
        or str(root).startswith(("\\\\", "//"))
    ):
        raise ValueError("请填写本地绝对路径")
    if os.name == "nt":
        import ctypes

        if (
            len(root.drive) != 2
            or ":" in str(root)[2:]
            or ctypes.windll.kernel32.GetDriveTypeW(root.anchor) not in (2, 3)
        ):
            raise ValueError("请选择本机磁盘目录")
    if not plain(root) or not root.is_dir():
        raise ValueError("未找到普通目录，请粘贴已有模型目录的完整路径")
    return root


def reuse(root, item, target, tick):
    rel = Path(item["file"])
    mismatch = False
    for source in dict.fromkeys(
        [
            root / rel,
            root / "models" / rel,
            root / "ComfyUI" / "models" / rel,
            root / rel.name,
        ]
    ):
        if not plain(source) or not source.is_file():
            continue
        mismatch = True
        if not env.present(item, source):
            continue
        env.room(item["size"] + env.MODEL_RESERVE)
        target.parent.mkdir(parents=True, exist_ok=True)
        digest = hashlib.sha256()
        tmp = None
        try:
            with (
                source.open("rb") as stream,
                tempfile.NamedTemporaryFile(
                    dir=target.parent, suffix=".import", delete=False
                ) as out,
            ):
                tmp = Path(out.name)
                while block := stream.read(4 << 20):
                    digest.update(block)
                    out.write(block)
                    tick("复制并校验 " + rel.name, out.tell(), item["size"])
            if digest.hexdigest() != item["sha256"]:
                continue
            if os.name == "nt":
                tmp.rename(target)  # Windows rename refuses existing files.
            else:
                os.link(tmp, target)
            return "imported"
        finally:
            if tmp is not None:
                tmp.unlink(missing_ok=True)
    return "mismatch" if mismatch else "missing"


def maintain(data, tick):
    key, op = data["key"], data["op"]
    runtime = key == "runtime"
    if op not in ("audit", "reuse", "repair") or runtime and op == "reuse":
        raise ValueError("不支持的维护操作")
    if op == "repair" and data.get("confirm") is not True:
        raise ValueError("请确认备份损坏项")
    root = source_root(data.get("path", "")) if op == "reuse" else None
    backup = None
    rows = []

    def report(path, state):
        nonlocal backup
        if op == "repair" and state == "broken":
            if backup is None:
                folder = env.BASE / "backup"
                if not plain(folder):
                    raise ValueError("备份目录为链接，请手动处理")
                folder.mkdir(exist_ok=True)
                backup = Path(tempfile.mkdtemp(prefix=key + "-", dir=folder))
            dest = backup / path.relative_to(env.BASE)
            dest.parent.mkdir(exist_ok=True, parents=True)
            path.rename(dest)
            state = "saved"
        rows.append(dict(name=str(path.relative_to(env.BASE).as_posix()), state=state))

    if runtime:
        folder = env.PORTABLE
        tick("检查引擎入口", 0, 0)
        if not all(plain(p) for p in (folder, env.PY, env.COMFY)):
            report(folder, "blocked")
        elif env.runtime_ready():
            report(folder, "ready")
        else:
            report(
                folder,
                "broken"
                if folder.is_dir()
                else "blocked"
                if folder.exists()
                else "missing",
            )
        items = [
            (f, env.CACHE / f["file"])
            for f in (env.UNPACK, env.ARCHIVE)
            if (env.CACHE / f["file"]).exists()
        ]
    else:
        items = [(f, env.MODELS / f["file"]) for f in env.ALL_PACKS[key]["files"]]
    for item, target in items:
        tick("检查 " + target.name, 0, 0)
        if not plain(target) or target.exists() and not target.is_file():
            state = "blocked"
        elif target.exists():
            state = "valid" if env.verify(item, target, tick) else "broken"
        elif root:
            state = reuse(root, item, target, tick)
        else:
            state = "missing"
        report(target, state)
    return dict(
        rows=rows, backup=backup.relative_to(env.BASE).as_posix() if backup else None
    )
