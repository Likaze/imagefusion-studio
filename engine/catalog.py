"""Hints from optional local LoRA sidecars. No directory input from the network."""

import json
from functools import lru_cache
from pathlib import Path


def read_hint(path: Path) -> dict:
    # Prefer the user's own metadata. Companion files in the optional Krea
    # catalog have two naming conventions. Never use paths or URLs inside them.
    for suffix in (".civitai.info", ".json", ".info", ".safetensors.rgthree-info.json"):
        p = path.with_suffix(suffix)
        limit = 512 * 1024 if suffix.endswith(".rgthree-info.json") else 256 * 1024
        try:
            if not p.is_file() or p.is_symlink() or p.stat().st_size > limit:
                continue
            with p.open("rb") as f:
                raw = f.read(limit + 1)
            if len(raw) > limit:
                continue
            info = json.loads(raw.decode("utf-8-sig"))
            if not isinstance(info, dict):
                continue

            def short(v):
                return " ".join(v.split())[:90] if isinstance(v, str) else ""

            def words(v):
                if isinstance(v, str):
                    v = v.split(",")
                if not isinstance(v, list):
                    return []
                values = (t.get("word") if isinstance(t, dict) else t for t in v[:30])
                return list(dict.fromkeys(w for t in values if (w := short(t))))[:12]

            model = info.get("model")
            title = short(model.get("name")) if isinstance(model, dict) else ""
            if not title:
                title = short(info.get("name"))
            base = short(info.get("baseModel") or info.get("preferred base model"))
            triggers = words(info.get("trainedWords") or info.get("activation text"))
            tags = words(info.get("tags"))
            if title or base or triggers or tags:
                hint = dict(title=title, base=base, words=triggers, tags=tags)
                notes = info.get("anomalous_custom_notes") or info.get("userNote")
                if isinstance(notes, str):
                    for line in notes[:1024].splitlines():
                        if line.strip().startswith("效果："):
                            effect = short(line.partition("：")[2])
                            if effect:
                                hint["effect"] = effect
                            break
                return hint
        except (OSError, ValueError, RecursionError):
            continue
    return {}


def sizes(root: Path, names: list[str]) -> dict[str, int]:
    # Disk usage comes from file stats. We don't read the weights to list them.
    out = {}
    for name in names:
        try:
            out[name] = (root / name).stat().st_size
        except OSError:
            continue
    return out


@lru_cache(maxsize=512)
def embedded_base(path, size, modified):
    # Cache by stat information. Read only the bounded safetensors header.
    try:
        with path.open("rb") as stream:
            length = int.from_bytes(stream.read(8), "little")
            if not 2 <= length <= min(size-8, 2**20):
                return ""
            meta = json.loads(stream.read(length)).get("__metadata__", {})
            for key in ("ss_base_model_version", "modelspec.architecture", "ss_sd_model_name"):
                value = meta.get(key)
                if isinstance(value, str) and value.strip():
                    return value.strip()[:100]
    except (AttributeError, ValueError, OSError, RecursionError):
        pass
    return ""


def hints(root: Path, names: list[str]) -> dict:
    out = {}
    for name in names:
        path = root / name
        details = read_hint(path)
        if not details.get("base") and not path.is_symlink():
            try:
                stat = path.stat()
                base = embedded_base(path, stat.st_size, stat.st_mtime_ns)
                if base:
                    if not details:
                        details = dict(title="", words=[], tags=[])
                    details["base"] = base
            except OSError:
                pass
        if preview_file(path):
            if not details:
                details = dict(title="", base="", words=[], tags=[])
            details["preview"] = True
        if details:
            out[name] = details
    return out


# Only adjacent local raster samples are supported. Never follow links from JSON.
MAX_PREVIEW = 4 * 1024 * 1024


def preview_file(path: Path):
    for prefix in (".preview", ""):
        for suffix, mime in [
            (".png", "image/png"),
            (".jpg", "image/jpeg"),
            (".jpeg", "image/jpeg"),
            (".webp", "image/webp"),
        ]:
            item = path.with_suffix(prefix + suffix)
            try:
                if (
                    item.is_file()
                    and not item.is_symlink()
                    and 0 < item.stat().st_size <= MAX_PREVIEW
                ):
                    return item, mime
            except OSError:
                continue
    return None


def preview_bytes(root: Path, name: str, allowed: list[str]):
    if not isinstance(name, str) or name not in allowed:
        raise ValueError("未找到这个 LoRA")
    choice = preview_file(root / name)
    if not choice or not choice[0].resolve().is_relative_to(root.resolve()):
        raise ValueError("没有本地预览")
    path, mime = choice
    with path.open("rb") as f:
        buf = f.read(MAX_PREVIEW + 1)
    if len(buf) > MAX_PREVIEW or not (
        (mime == "image/png" and buf.startswith(b"\x89PNG\r\n\x1a\n"))
        or (mime == "image/jpeg" and buf.startswith(b"\xff\xd8\xff"))
        or (mime == "image/webp" and buf.startswith(b"RIFF") and buf[8:12] == b"WEBP")
    ):
        raise ValueError("无效的预览图")
    return buf, mime
