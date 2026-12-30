"""Preview and package only Mica's native API graphs. This module never runs them."""

import io
import json
import uuid
import guidance
import zipfile

from graph import PACKS, SCALES, graph
from run import validate_png
from image_limits import MAX_STYLE_REFS, input_size


def image_names(data, prefix):
    count = data.get("styleCount", 1)
    if type(count) is not int or not 1 <= count <= MAX_STYLE_REFS:
        raise ValueError("参考图最多六张")
    names = [prefix + ".png"]
    if count > 1:
        guide = data.get("guide")
        if (data.get("masked") or not data.get("inputSize")
                or not guidance.supports_group(data["key"], guide)):
            raise ValueError("多图需要画风参考或 IP-Adapter，不能同时使用选区")
        names.extend(f"{prefix}-ref{i}.png" for i in range(2, count + 1))
    elif data.get("masked"):
        names.append(prefix + "-mask.png")
    return names


def plan_graph(data, *, exporting=False, prefix="Mica-reference"):
    key = data["key"]
    if key not in PACKS:
        raise ValueError("请选择一个可用的工作流")
    size = data.get("inputSize")
    source = None
    spec = {
        k: data[k]
        for k in (
            "areas",
            "guide",
            "shape",
            "negative",
            "layers",
            "seed",
            "scale",
            "denoise",
            "tuning",
            "refine",
        )
        if k in data
    }
    if type(spec.get("seed")) is not int:
        raise ValueError("请检查种子")
    spec["compact"] = data.get("compact") is True
    if size is not None:
        spec["inputSize"] = input_size(size)
        spec["alpha"] = data.get("alpha") is True
        source = prefix + ".png"
    names = image_names(data, prefix)
    if len(names) > 1 and not data.get("masked"):
        spec["_refs"] = names[1:]
    if data.get("masked"):
        if not source or size != spec.get("shape") or key not in ("anime", "krea"):
            raise ValueError("请检查选区和参考图尺寸")
        spec["_mask"] = prefix + "-mask.png"
    prompt = data.get("prompt", "").strip()
    empty = key not in SCALES and not prompt
    if exporting and empty:
        raise ValueError("请先填写画面描述再导出")
    # A blank draft can be tuned before the user starts typing.
    spec["prompt"] = prompt or "…"
    nodes = graph(key, spec, source)
    if empty:
        for node in nodes.values():
            if node["class_type"] == "CLIPTextEncode":
                node["inputs"]["text"] = ""
                break
            if node["class_type"] in ("TextGenerateV2", "TextEncodeQwenImageEditPlus"):
                node["inputs"]["prompt"] = ""
                break
    return nodes


def package(data, images):
    """Include only selected, normalized PNGs. Never package checkpoints or paths."""
    prefix = "Mica-" + uuid.uuid4().hex[:10]
    names = image_names(data, prefix)
    if len(images) != len(names):
        raise ValueError("缺少需要导出的参考图或选区")
    for i, img in enumerate(images):
        size = validate_png(img)
        if (i == 0 or data.get("masked")) and size != data.get("inputSize"):
            raise ValueError("图片已经改变，请重新打开工作流")
    graph_data = plan_graph(
        {**data, "alpha": images[0][25] in (4, 6)}, exporting=True, prefix=prefix
    )
    with io.BytesIO() as out:
        with zipfile.ZipFile(out, "w") as z:
            z.writestr(
                prefix + "-API.json",
                json.dumps(graph_data, ensure_ascii=False, indent=2).encode(),
            )
            for i, content in enumerate(images):
                z.writestr("input/" + names[i], content)
            z.writestr(
                "README.txt",
                (
                    "这是 ComfyUI 的 API 工作流，使用本地已安装的模型和 LoRA。\n"
                    "请将 input 中的 PNG 放进目标 ComfyUI 的输入目录，保留文件名。\n"
                    "把 JSON 作为 prompt 的值提交给 /api/prompt。它不含画布布局。\n"
                    "压缩包包含输入图、可能的选区和提示词。分享前请确认内容。\n"
                ).encode("utf-8-sig"),
            )
        return out.getvalue()
