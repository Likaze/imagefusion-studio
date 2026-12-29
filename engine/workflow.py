"""Preview and package only Mica's native API graphs. This module never runs them."""

import io
import json
import uuid
import zipfile

from graph import PACKS, SCALES, graph
from run import validate_png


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
        if not (
            isinstance(size, list)
            and len(size) == 2
            and all(type(x) is int and 32 <= x <= 4096 for x in size)
            and size[0] * size[1] <= 3500000
        ):
            raise ValueError("图片尺寸超出工作流范围")
        spec["inputSize"] = size
        spec["alpha"] = data.get("alpha") is True
        source = prefix + ".png"
    if data.get("masked"):
        if not source or size != spec.get("shape") or key != "anime":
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
    return nodes


def package(data, images):
    """Include only selected, normalized PNGs. Never package checkpoints or paths."""
    if len(images) != (2 if data.get("masked") else 1):
        raise ValueError("缺少需要导出的参考图或选区")
    if any(validate_png(img) != data.get("inputSize") for img in images):
        raise ValueError("图片已经改变，请重新打开工作流")
    prefix = "Mica-" + uuid.uuid4().hex[:10]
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
                z.writestr("input/" + prefix + ("-mask.png" if i else ".png"), content)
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
