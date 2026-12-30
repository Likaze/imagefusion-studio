"""Pixel operations run in the private Comfy Python (Pillow + NumPy)."""
import json
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
from PIL import Image


def crop(source, dest, size, rect, fast):
    left, top, right, bottom = rect
    with Image.open(source) as image:
        sx, sy = image.width / size[0], image.height / size[1]
        box = (left*sx, top*sy, min(image.width, right*sx), min(image.height, bottom*sy))
        w, h = right-left, bottom-top
        # ESRGAN needs source pixels. SeedVR2 accepts an already enlarged crop.
        if fast:
            w, h = max(1, round(w*sx)), max(1, round(h*sy))
        image.convert("RGB").resize((w, h), Image.Resampling.LANCZOS, box).save(dest)


def chunk(stream, name, data):
    stream.write(struct.pack(">I", len(data)))
    stream.write(name)
    stream.write(data)
    stream.write(struct.pack(">I", zlib.crc32(data, zlib.crc32(name))))


def merge(root, source, size, tiles, alpha):
    width, height = size
    encoder = zlib.compressobj(3)
    mask = None
    if alpha:
        with Image.open(source) as im:
            mask = im.convert("RGBA").getchannel("A")
    with (root / "result.tmp").open("wb") as stream:
        stream.write(b"\x89PNG\r\n\x1a\n")
        chunk(stream, b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 6 if alpha else 2, 0, 0, 0))
        # Bound RAM independently of output height. Weight overlapping borders
        # in both dimensions, including junctions between unequal tile sizes.
        for start in range(0, height, 128):
            stop = min(start + 128, height)
            accum = np.zeros((stop-start, width, 4), dtype=np.float32)
            for filename, rect in tiles:
                x, y, r, b = rect
                a, z = max(y, start), min(b, stop)
                if a >= z:
                    continue
                with Image.open(root / filename) as tile:
                    rgb = tile.convert("RGB")
                    if rgb.size != (r-x, b-y):
                        rgb = rgb.resize((r-x,b-y), Image.Resampling.LANCZOS)
                    pixels = np.asarray(rgb.crop((0,a-y,r-x,z-y)))
                u = np.arange(r-x)
                v = np.arange(a-y,z-y)
                fx = np.minimum(64, np.minimum(u+1, r-x-u))
                fy = np.minimum(64, np.minimum(v+1, b-y-v))
                weight = (fy[:, None] * fx).astype(np.float32)
                band = accum[a-start:z-start, x:r]
                band[:,:,:3] += pixels * weight[:,:,None]
                band[:,:,3] += weight
            if not accum[:,:,3].all():
                raise ValueError("Incomplete tile coverage")
            out = np.rint(accum[:,:,:3] / accum[:,:,3:]).astype('uint8')
            if mask is not None:
                box = (0, start*mask.height/height, mask.width, stop*mask.height/height)
                plane = mask.resize((width,stop-start), Image.Resampling.LANCZOS, box)
                out = np.dstack((out,np.asarray(plane)))
            data = encoder.compress(b"".join(b"\0"+row.tobytes() for row in out))
            if data:
                chunk(stream, b"IDAT", data)
        chunk(stream, b"IDAT", encoder.flush())
        chunk(stream, b"IEND", b"")


if __name__ == "__main__":
    root = Path(sys.argv[1])
    command = json.loads((root / "action.json").read_text(encoding="utf8"))
    if command["op"] == "crop":
        crop(*command["args"])
    else:
        merge(root, *command["args"])
