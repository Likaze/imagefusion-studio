"""Store a flattened PNG as a new artwork without touching its source."""

from pathlib import Path
import json
import struct
import time
import uuid
import zlib


def inspect_png(raw):
    """Accept only the minimal RGBA8 format produced by the local compositor."""
    if len(raw) > 50_000_000 or raw[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("请选择 50 MB 以内的合成 PNG")
    offset = 8
    for typ in (b"IHDR", b"IDAT", b"IEND"):
        if offset + 12 > len(raw):
            raise ValueError("合成图不完整")
        size, kind = struct.unpack_from(">I4s", raw, offset)
        end = offset + 8 + size
        if (
            kind != typ
            or end + 4 > len(raw)
            or zlib.crc32(memoryview(raw)[offset + 4 : end])
            != struct.unpack_from(">I", raw, end)[0]
        ):
            raise ValueError("合成图校验失败")
        if kind == b"IHDR":
            if size != 13 or raw[offset + 16 : end] != bytes([8, 6, 0, 0, 0]):
                raise ValueError("请使用静态 RGBA8 图片")
            w, h = struct.unpack_from(">II", raw, offset + 8)
            if not (1 <= w <= 5000 and 1 <= h <= 5000 and w * h <= 10_000_000):
                raise ValueError("合成图超出尺寸限制")
        elif kind == b"IDAT":
            stride = 4 * w + 1
            decoder = zlib.decompressobj()
            try:
                data = decoder.decompress(
                    memoryview(raw)[offset + 8 : end], stride * h + 1
                )
            except zlib.error as exc:
                raise ValueError("合成图压缩数据无效") from exc
            if (
                len(data) != stride * h
                or not decoder.eof
                or decoder.unused_data
                or max(data[::stride]) > 4
            ):
                raise ValueError("合成图数据异常")
        elif size or end + 4 != len(raw):
            raise ValueError("合成图尾部异常")
        offset = end + 4
    return [w, h]


def save(raw, output: Path, db):
    dims = inspect_png(raw)
    name = "Mica_mix_" + uuid.uuid4().hex[:16] + ".png"
    destination = output / name
    info = dict(key="mix", shape=dims, created=int(time.time()))
    with destination.open("xb") as stream:
        try:
            stream.write(raw)
            stream.flush()
        except BaseException:
            stream.close()
            destination.unlink(missing_ok=True)
            raise
    try:
        with db() as conn:
            conn.execute("INSERT INTO art VALUES (?,?)", (name, json.dumps(info)))
    except BaseException:
        destination.unlink(missing_ok=True)
        raise
    return dict(file=name, **info)
