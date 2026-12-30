"""Local checkpoint discovery. Inspect only the safetensors header."""
import json
import os
import tempfile
from functools import lru_cache
from pathlib import Path

HEADER_LIMIT = 16 << 20
EXTERNAL = "external-checkpoints.json"


def external(base):
    try:
        path = json.loads((base / EXTERNAL).read_text("utf8"))["studio"]["checkpoints"]
        if isinstance(path, str) and Path(path).is_absolute() and not any(c in path for c in "\r\n"):
            return path
    except (OSError, KeyError, ValueError, TypeError):
        pass
    return ""


def connect(base, value):
    config = base / EXTERNAL
    if not value:
        config.unlink(missing_ok=True)
        return
    path = Path(value)
    if (not path.is_absolute() or value.startswith(("\\\\","//")) or
            any(c in value for c in "\r\n") or path.parent == path or not path.is_dir()):
        raise ValueError("请填写本机已有的模型文件夹绝对路径")
    path = path.resolve()
    if path == (base/"models"/"checkpoints").resolve():
        raise ValueError("这是工作室的默认目录，已自动扫描")
    temp = config.with_suffix(".tmp")
    # Comfy reads this JSON object as a YAML mapping.
    temp.write_text(json.dumps({"studio":{"checkpoints":str(path)}},ensure_ascii=False), "utf8")
    temp.replace(config)


def inspect_header(raw, size):
    n = int.from_bytes(raw[:8],"little")
    if not 2 <= n <= HEADER_LIMIT or len(raw)!=8+n or size<=len(raw):
        raise ValueError("文件头无效或文件不完整")
    h = json.loads(raw[8:])
    if not isinstance(h,dict):
        raise ValueError("模型文件头格式错误")
    meta = h.pop("__metadata__",{})
    offsets = []
    for item in h.values():
        if not isinstance(item,dict):
            raise ValueError("权重信息损坏")
        pair = item.get("data_offsets")
        if not isinstance(pair,list) or len(pair)!=2 or not all(type(x) is int for x in pair):
            raise ValueError("缺少张量范围")
        offsets.append(pair)
    end = 0
    for a,b in sorted(offsets):
        if a!=end or b<a:
            raise ValueError("模型张量范围不连续")
        end = b
    if end!=size-len(raw):
        raise ValueError("文件长度不符，请检查下载是否完整")
    tag = str(meta.get("modelspec.architecture","")).lower() if isinstance(meta,dict) else ""
    keys = tuple(h)
    if any(any(t in k.lower() for t in ("lora_",".lora","lokr_","hada_")) for k in keys):
        return "LoRA", "请在创作页进入 LoRA 库导入"
    if any(k.startswith(("control_model.","controlnet_","zero_convs.")) for k in keys):
        return "ControlNet", "请放入 data/models/controlnet，在参考控制中选择"
    if any(k.startswith(("ip_adapter.","image_proj.")) for k in keys):
        return "IP-Adapter", "请放入 data/models/ipadapter，并准备匹配的视觉编码器"
    if "flux" in tag or any(k.startswith(("double_blocks.","model.diffusion_model.double_blocks.")) for k in keys):
        return "FLUX / DiT", "需要对应的扩散模型加载器和编码器"
    if "krea" in tag:
        return "Krea", "请在模型管理中选择匹配的 Krea 版本"
    if any(k.startswith("model.diffusion_model.") for k in keys):
        if not all(any(k.startswith(prefix) for k in keys) for prefix in
                   ("first_stage_model.","conditioner.embedders.0.","conditioner.embedders.1.")):
            return "独立组件或其他架构", "光辉工作流需要包含双文本编码器和 VAE 的 SDXL 整合底模"
        widths = [v["shape"][-1] for k,v in h.items() if k.endswith("attn2.to_k.weight")
                  and isinstance(v.get("shape"),list) and v["shape"]]
        if 2048 in widths or "stable-diffusion-xl" in tag:
            return "SDXL", ""
    if any(k.startswith(("encoder.conv_in.","decoder.conv_in.","transformer_blocks.","text_model.","model.layers.")) for k in keys):
        return "独立组件", "需要配套底模和加载工作流，无法单独作为 SDXL 底模使用"
    return "待确认", ""


@lru_cache(maxsize=256)
def classify(path, size, modified):
    try:
        with path.open("rb") as f:
            prefix = f.read(8)
            length = int.from_bytes(prefix,"little")
            if length>HEADER_LIMIT:
                return "待确认",""
            return inspect_header(prefix+f.read(length),size)
    except (ValueError, OSError, RecursionError):
        return "待确认",""


def inspect_file(path):
    stat = path.stat()
    kind, reason = classify(path,stat.st_size,stat.st_mtime_ns)
    return dict(kind=kind,reason=reason,size=stat.st_size)


def receive(root, name, stream, size, confirmed):
    if root.is_symlink() or not root.resolve().is_relative_to(root.parent.resolve()):
        raise ValueError("请检查模型目录")
    dest = root / name
    if dest.exists() or dest.is_symlink():
        raise ValueError("同名模型已存在，请换一个文件名")
    prefix = stream.read(8)
    n = int.from_bytes(prefix,"little")
    if n>HEADER_LIMIT or n+8>=size:
        raise ValueError("无效的 safetensors 文件")
    raw = prefix+stream.read(n)
    kind, reason = inspect_header(raw,size)
    if reason or (kind!="SDXL" and not confirmed):
        raise ValueError(reason or "请先确认底模适配 SDXL")
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=root, delete=False) as f:
            tmp = Path(f.name)
            f.write(raw)
            left = size-len(raw)
            while left:
                block = stream.read(min(4<<20,left))
                if not block:
                    raise ValueError("导入中断，请重新选择文件")
                f.write(block)
                left -= len(block)
        if os.name=="nt":
            tmp.rename(dest)
        else:
            os.link(tmp,dest)
    finally:
        if tmp:
            tmp.unlink(missing_ok=True)
    return dict(file=name,kind=kind)
