"""Copy a closed, trusted Mica data folder into an unused installation, never merge."""

import contextlib
import os
from pathlib import Path
import shutil
import sqlite3
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
DIRS = ("models", "output", "downloads", "runtime", "trash")
FLAGS = ("mode.pro", "theme.dark")


def linked(p):
    return p.is_symlink() or getattr(p, "is_junction", lambda: False)()


def check_tree(p):
    if linked(p):
        raise ValueError(f"不自动复制链接或目录联接，请单独处理 {p.name}")
    if p.is_dir():
        for child in p.iterdir():
            yield from check_tree(child)
    elif p.is_file():
        yield p
    else:
        raise ValueError("目录中有特殊文件，请检查 " + p.name)


@contextlib.contextmanager
def old_lock(source):
    lock = source / "instance.lock"
    if sys.platform != "win32" or not lock.is_file():
        yield
        return
    import msvcrt

    with lock.open("r+b") as fh:
        try:
            msvcrt.locking(fh.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError as e:
            raise ValueError("旧版可能还在运行，请先退出。") from e
        yield


def migrate(folder, root=ROOT):
    src = Path(folder).resolve(strict=True)
    if (src / "data" / "gallery.db").is_file():
        src = src / "data"
    root = root.resolve(strict=True)
    destination = root / "data"
    db = src / "gallery.db"
    if linked(src) or not db.is_file() or linked(db):
        raise ValueError("找不到旧作品库。请拖入旧版 Mica 或 data 文件夹。")
    if root.is_relative_to(src) or src.is_relative_to(root):
        raise ValueError("新旧版本需要放在两个独立的文件夹。")
    if destination.exists() or linked(destination):
        raise ValueError(
            "新版已有 data。为保护两边的作品，请解压到新的空目录，首次启动前迁移。"
        )
    if any((src / ("gallery.db" + s)).exists() for s in ("-wal", "-journal", "-shm")):
        raise ValueError("作品库可能尚未关闭，请在旧版正常退出后重试。")
    with old_lock(src):
        items = [db]
        for name in DIRS + FLAGS:
            path = src / name
            if path.exists() or linked(path):
                items.extend(check_tree(path))
        sizes = [p.stat().st_size for p in items]
        need = sum(sizes)
        if shutil.disk_usage(root).free < need + 100_000_000:
            raise ValueError(f"空间不足，请至少预留 {need / 1e9 + 0.1:.2f} GB")
        print(
            f"正在复制 {len(items)} 个文件，约 {need / 1e9:.2f} GB。原目录保留。",
            flush=True,
        )
        with tempfile.TemporaryDirectory(prefix=".mica-copy-", dir=root) as tmp:
            copy = Path(tmp) / "data"
            for i, (p, size) in enumerate(zip(items, sizes)):
                out = copy / p.relative_to(src)
                out.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(p, out)
                if out.stat().st_size != size:
                    raise ValueError("迁移过程中有文件变化，请退出旧版后重试。")
                if (i + 1) % 1000 == 0 or size >= 500_000_000:
                    print(f"已复制 {i + 1} / {len(items)}", flush=True)
            with contextlib.closing(sqlite3.connect(copy / "gallery.db")) as conn:
                if conn.execute("PRAGMA quick_check").fetchone() != ("ok",):
                    raise ValueError("旧版作品库自检失败，未启用副本。")
                conn.execute("SELECT file,info FROM art LIMIT 1").fetchall()
            if destination.exists() or linked(destination):
                raise ValueError("迁移期间新版已启动，已停止。")
            copy.rename(destination)
    return len(items)


if __name__ == "__main__":
    try:
        print("仅从你自己的旧版迁移。请确认两个版本都已退出。")
        folder = (
            sys.argv[1]
            if len(sys.argv) == 2
            else input("输入旧版文件夹路径，或把旧版文件夹拖进窗口后按回车：")
            .strip()
            .strip('"')
        )
        if not folder:
            raise ValueError("未指定旧目录")
        count = migrate(folder)
        print(f"已复制 {count} 个文件并检查作品库。可以启动 ImageFusion.exe 了。")
    except (OSError, sqlite3.Error, ValueError) as exc:
        print("未迁移。", exc)
        sys.exit(1)
