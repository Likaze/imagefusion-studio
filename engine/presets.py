"""Small named creation recipes. Never store source images or engine secrets."""

import json
import guidance
import sqlite3
import uuid
from graph import graph

ROLES = ("角色", "画风", "光影")


def prepare(c):
    c.execute("""CREATE TABLE IF NOT EXISTS presets (
        id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE,
        recipe TEXT NOT NULL)""")


def text(s, limit):
    if not isinstance(s, str) or len(s) > limit or "\x00" in s:
        raise ValueError("配方文字过长或无效")
    return s


def normalize(item, *, project=False):
    if not isinstance(item, dict) or item.get("key") not in ("anime", "krea"):
        raise ValueError("配方只适用于创作模型")
    key = item["key"]
    draft = text(item.get("draft", ""), 2400)
    negative = text(item.get("negative", ""), 1200)
    style = item.get("style", -1)
    if type(style) is not int or not -1 <= style < 24:
        raise ValueError("画风已失效")
    shape = item.get("shape")
    if (
        not isinstance(shape, list)
        or len(shape) != 2
        or any(type(x) is not int for x in shape)
    ):
        raise ValueError("请检查配方尺寸")
    lighting = item.get("lighting", False)
    refine = item.get("refine", False)
    if type(lighting) is not bool or type(refine) is not bool:
        raise ValueError("无效的配方设置")
    denoise = item.get("denoise", 0.22 if refine else 0.55)
    if type(denoise) not in (float, int) or not 0.1 <= denoise <= (
        0.4 if refine else 1
    ):
        raise ValueError("重绘强度超出可选范围")
    seed = item.get("seed")
    layers = item.get("layers", [])
    allowed = ROLES + tuple(f"叠加 {i}" for i in range(4,65))
    if not isinstance(layers, list) or len(layers) > len(allowed):
        raise ValueError("每组最多 64 项 LoRA")
    accepted = []
    roles = set()
    for layer in layers:
        if not isinstance(layer, dict):
            raise ValueError("请检查本地 LoRA")
        role = layer.get("role")
        strength = layer.get("strength")
        if role not in allowed or role in roles or type(strength) not in (int, float):
            raise ValueError("请检查 LoRA 分类与权重")
        roles.add(role)
        accepted.append(
            dict(file=text(layer.get("file"), 1024), role=role, strength=strength)
        )
    saved = dict(
        key=key,
        shape=shape,
        negative=negative,
        style=style,
        lighting=lighting,
        denoise=denoise,
        layers=accepted,
        tuning=item.get("tuning", {}),
        refine=refine,
        draft=draft,
    )
    areas = guidance.areas(item.get("areas"), key, refine)
    if areas:
        saved["areas"] = areas
    guide = guidance.validate(item.get("guide"), key, True, refine, project=project)
    if guide:
        saved["guide"] = guide
    if seed is not None:
        saved["seed"] = seed
    # Validate the same parameter combinations as the worker. Building the
    # graph is pure and does not load or download weights.
    # Validate the rest of a project while a vision encoder is still unselected.
    preview = guide
    if project and "adapter" in guide and "vision" not in guide:
        preview = {k: v for k, v in guide.items() if k not in ("adapter", "combine")}
    graph(
        key,
        {
            **saved,
            "guide": preview,
            "seed": 0 if seed is None else seed,
            "prompt": draft.strip() or "preview",
            "inputSize": [512, 512],
        },
        "draft.png" if refine or guide.get("styleRef") or guide.get("control") or guide.get("adapter") else None,
    )
    return saved


def list_all(c):
    return [
        dict(id=ident, name=name, recipe=json.loads(body))
        for ident, name, body in c.execute(
            "SELECT id,name,recipe FROM presets ORDER BY rowid DESC"
        )
    ]


def add(c, data):
    name = text(data.get("name"), 40).strip()
    if not name or not name.isprintable():
        raise ValueError("请输入简短的配方名称")
    recipe = normalize(data.get("recipe"))
    ident = uuid.uuid4().hex
    try:
        c.execute(
            "INSERT INTO presets(id,name,recipe) VALUES(?,?,?)",
            (ident, name, json.dumps(recipe, ensure_ascii=False, allow_nan=False)),
        )
    except sqlite3.IntegrityError as e:
        raise ValueError("已存在同名配方，请换个名字") from e
    return dict(id=ident, name=name, recipe=recipe)


def remove(c, data):
    ident = data.get("id")
    if (
        not isinstance(ident, str)
        or c.execute(
            "DELETE FROM presets WHERE id=? AND name=?",
            (ident, text(data.get("name"), 40)),
        ).rowcount
        != 1
    ):
        raise ValueError("配方已变更，请重新打开配方列表")
    return dict(id=ident)


def import_pack(c, pack):
    """A declarative extension can register templates, never code or raw nodes."""
    if (
        not isinstance(pack, dict)
        or set(pack) != {"format", "workflows"}
        or pack.get("format") != "imagefusion.workflows/1"
    ):
        raise ValueError("请选择 ImageFusion 工作流包")
    items = pack["workflows"]
    if not isinstance(items, list) or not 1 <= len(items) <= 24:
        raise ValueError("每次可导入 1 到 24 条工作流")
    result = []
    for item in items:
        if not isinstance(item, dict) or set(item) != {"name", "recipe"}:
            raise ValueError("工作流条目格式有误")
        recipe = item["recipe"]
        if not isinstance(recipe, dict) or set(recipe) - {
            "areas",
            "key",
            "draft",
            "style",
            "lighting",
            "negative",
            "layers",
            "shape",
            "seed",
            "denoise",
            "refine",
            "tuning",
            "guide",
        }:
            raise ValueError("工作流含不支持的字段")
        result.append(add(c, item))
    return result
