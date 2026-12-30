"""Optional local SDXL resources; model selections are basenames, never paths."""

from pathlib import PureWindowsPath
import re
import json
from pathlib import Path

# Fixed Comfy-Org file list. Precision selection never accepts a client path.
KREA_EXTRAS = json.loads(Path(__file__).with_name("krea.json").read_text(encoding="utf-8"))
KREA_MODELS = (set(KREA_EXTRAS) - {"kreaStyle"}) | {"krea"}

FOLDERS = {
    "checkpoint": "checkpoints",
    "control": "controlnet",
    "adapter": "ipadapter",
    "vision": "clip_vision",
}
PLUGIN = "ComfyUI_IPAdapter_plus"


def valid(name):
    return (
        isinstance(name, str)
        and 0 < len(name) <= 240
        and name.lower().endswith(".safetensors")
        and PureWindowsPath(name).name == name
        and not re.search(r'[<>:"/\\|?*\x00-\x1f]', name)
        and not name.startswith((".", " "))
        and not PureWindowsPath(name).is_reserved()
    )


def plain(path, base):
    while path != base:
        if (
            path.is_symlink()
            or getattr(path, "is_junction", lambda: False)()
            or path.parent == path
        ):
            return False
        path = path.parent
    return True


def catalog(base, default):
    resources = {}
    for field, folder in FOLDERS.items():
        if field == "checkpoint":
            continue
        root = base / "models" / folder
        resources[field] = (
            sorted(
                f.name
                for f in root.glob("*.safetensors")
                if valid(f.name)
                and f.name.casefold() != default.casefold()
                and plain(f, base)
                and f.is_file()
                and f.stat().st_size > 0
            )
            if plain(root, base)
            else []
        )
    import model_library
    extra = model_library.external(base)
    info = {}
    seen = {default.casefold()}
    roots = [base / "models" / "checkpoints"]
    if extra:
        roots.append(Path(extra))
    for root in roots:
        if not plain(root,base if root==roots[0] else root.parent):
            continue
        try:
            for file in sorted(root.glob("*.safetensors")):
                key = file.name.casefold()
                if key in seen or not valid(file.name) or not plain(file, root) or not file.is_file():
                    continue
                seen.add(key)
                if file.stat().st_size:
                    info[file.name] = model_library.inspect_file(file)
        except OSError:
            continue
    resources.update(external=extra, checkInfo=info,
                     checkpoint=[name for name,item in info.items() if not item["reason"]])
    init = base / "custom_nodes" / PLUGIN / "__init__.py"
    resources["plugin"] = plain(init, base) and init.is_file()
    return resources


def supports_group(key, guide):
    return isinstance(guide, dict) and (
        (key == "krea" and guide.get("styleRef") is True)
        or (key == "anime" and bool(guide.get("adapter") and guide.get("vision")))
    )


def validate(value, key, reference, refine, *, project=False):
    if value is None or value == {}:
        return {}
    if key == "krea":
        if not isinstance(value, dict) or value.keys() - {"variant", "styleRef", "weight"}:
            raise ValueError("Krea 参考参数无效")
        variant = value.get("variant", "krea")
        if not isinstance(variant, str) or variant not in KREA_MODELS:
            raise ValueError("请重新选择 Krea 精度")
        result = dict(variant=variant)
        if type(value.get("styleRef", False)) is not bool:
            raise ValueError("请选择参考方式")
        if value.get("styleRef"):
            if not reference:
                raise ValueError("画风参考需要一张参考图")
            weight = value.get("weight", 1.0)
            if type(weight) not in (int, float) or not 0 < weight <= 2:
                raise ValueError("画风参考权重应大于 0 且不超过 2")
            result.update(styleRef=True, weight=weight)
        return result
    if (
        not isinstance(value, dict)
        or key != "anime"
        or value.keys() - set(FOLDERS) - {"kind", "weight", "influence", "guideOnly", "combine"}
    ):
        raise ValueError("只接受 SDXL 的本地参考控制")
    result = {}
    for field in FOLDERS:
        if field in value:
            if not valid(value[field]):
                raise ValueError("请选择模型目录内的 safetensors 文件名")
            result[field] = value[field]
    if ("adapter" in result) != ("vision" in result) and not (project and "adapter" in result):
        raise ValueError("IP-Adapter 需要对应的 CLIP Vision")
    if "adapter" in result:
        combine = value.get("combine", "average")
        if combine not in ("average", "norm average", "concat", "add", "subtract"):
            raise ValueError("请选择 IP-Adapter 支持的融合方式")
        result["combine"] = combine
    if "control" in result or "adapter" in result:
        if not reference or refine:
            raise ValueError("请导入参考图并关闭分块精修")
        kind = value.get("kind", "canny")
        if kind not in ("canny", "map"):
            raise ValueError("控制图类型无效")
        result.update(kind=kind, guideOnly=value.get("guideOnly") is True)
        for field, default in (("weight", 0.7), ("influence", 0.55)):
            weight = value.get(field, default)
            if type(weight) not in (float, int) or not 0 <= weight <= 1:
                raise ValueError("控制权重应在 0 到 1 之间")
            result[field] = weight
    return result


def require(value, local, permit):
    for field, folder in FOLDERS.items():
        if field in value and value[field] not in local[field]:
            raise ValueError("未找到所选文件，请刷新 data/models/" + folder)
    if "adapter" in value and (not local["plugin"] or permit is not True):
        raise ValueError("需手动安装并确认信任 ComfyUI_IPAdapter_plus")


def apply(node, settings, model, pos, neg, pixels, adapter_images=None):
    if "control" in settings:
        guide = (
            node("Canny", image=pixels, low_threshold=0.4, high_threshold=0.8)
            if settings["kind"] == "canny"
            else pixels
        )
        output = node(
            "ControlNetApplyAdvanced",
            positive=pos,
            negative=neg,
            control_net=node("ControlNetLoader", control_net_name=settings["control"]),
            image=guide,
            strength=settings["weight"],
            start_percent=0.0,
            end_percent=1.0,
        )
        pos, neg = output, [output[0], 1]
    if "adapter" in settings:
        model = node(
            "IPAdapterAdvanced",
            model=model,
            ipadapter=node("IPAdapterModelLoader", ipadapter_file=settings["adapter"]),
            clip_vision=node("CLIPVisionLoader", clip_name=settings["vision"]),
            image=adapter_images if adapter_images is not None else pixels,
            weight=settings["influence"],
            weight_type="linear",
            combine_embeds=settings.get("combine", "average") if adapter_images is not None else "concat",
            start_at=0.0,
            end_at=1.0,
            embeds_scaling="V only",
        )
    return model, pos, neg


def areas(items, key, refine):
    if items is None:
        return []
    if (
        not isinstance(items, list)
        or len(items) > 4
        or items
        and (key != "anime" or refine)
    ):
        raise ValueError("区域提示词适用于 SDXL 全图采样，最多四个区域")
    result = []
    for item in items:
        if (
            not isinstance(item, dict)
            or not isinstance(item.get("text"), str)
            or len(item["text"]) > 480
        ):
            raise ValueError("区域提示词格式错误")
        box = {name: item.get(name) for name in ("width", "height", "x", "y")}
        if any(type(v) is not int or not 0 <= v <= 100 for v in box.values()) or any(
            box[side] < 5 or box[axis] + box[side] > 100
            for axis, side in (("x", "width"), ("y", "height"))
        ):
            raise ValueError("区域超出画布")
        strength = item.get("strength", 1)
        if type(strength) not in (float, int) or not 0.1 <= strength <= 2:
            raise ValueError("区域强度超出范围")
        result.append(dict(**box, text=item["text"], strength=strength))
    return result


def regional(node, pos, clip, items):
    for area in items:
        if not area["text"].strip():
            continue
        local = node("CLIPTextEncode", text=area["text"], clip=clip)
        local = node(
            "ConditioningSetAreaPercentage",
            conditioning=local,
            strength=area["strength"],
            **{k: area[k] / 100 for k in ("x", "y", "width", "height")},
        )
        pos = node("ConditioningCombine", conditioning_1=pos, conditioning_2=local)
    return pos
