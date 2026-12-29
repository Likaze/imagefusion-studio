"""ImageScale node bounds and local, uncompressed image buffer budgets."""
import math

# ComfyUI v0.50.0 nodes.py ImageScale.INPUT_TYPES. Native ESRGAN skips ImageScale.
MAX_STYLE_REFS = 6
MAX_EDGE = 16384
PLANE_PIXELS = (128 * 1024**2) // 4
PNG_BYTES = 136 * 1024**2  # allow row filters and compressed stream overhead


def input_size(size):
    if not (
        isinstance(size, (list, tuple)) and len(size) == 2
        and all(type(n) is int and 1 <= n <= MAX_EDGE for n in size)
        and size[0] * size[1] <= PLANE_PIXELS
    ):
        raise ValueError("输入图长边最多 16384 px，单张解码后最多 128 MiB（约 3355 万像素）")
    return list(size)


def target(key, size, factor):
    w, h = input_size(size)
    if type(factor) not in (int, float) or not 1 <= factor <= MAX_EDGE:
        raise ValueError("请输入至少 1 倍的有效倍率，缩放节点单边上限为 16384 px")
    if key == "fast" and factor == 4:
        return w * 4, h * 4
    result = (math.floor(w * factor + .5), math.floor(h * factor + .5))
    if max(result) > MAX_EDGE:
        raise ValueError(f"目标 {result[0]} × {result[1]} 超过 ComfyUI 缩放节点的单边上限 16384 px")
    if key == "detail" and min(result) < 2:
        raise ValueError("SeedVR2 的目标短边至少为 2 px")
    return result
