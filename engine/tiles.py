"""Resumable, single-worker enhancement. Checkpoints belong to one input and recipe."""
import hashlib
import json
import os
import subprocess
import time
from pathlib import Path

from image_limits import target
from install import BASE, CREATE_FLAGS, PY, room


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def pixels(root, report, op, *args):
    (root / "action.json").write_text(json.dumps(dict(op=op,args=args)), encoding="utf8")
    with (BASE / "engine.log").open("ab") as log:
        proc = subprocess.Popen([str(PY), "-s", str(Path(__file__).with_name("tile_pixels.py")), str(root)],
                                creationflags=CREATE_FLAGS, stdout=log, stderr=log)
        try:
            while proc.poll() is None:
                report("合并分块" if op == "merge" else "准备分块", 0, 0)
                time.sleep(.25)
            if proc.returncode:
                raise ValueError("分块读写失败，检查磁盘和 data/engine.log，重试可续跑")
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait()


def split(box):
    x, y, r, b = box
    if r-x >= b-y:
        mid = (r+x)//2
        return [(x,y,mid,b), (mid,y,r,b)]
    mid = (b+y)//2
    return [(x,y,r,mid), (x,mid,r,b)]


def enhance(key, source, cfg, requested_seed, render, memory_error, report, check):
    width, height = size = target(key, cfg["inputSize"], cfg["scale"])
    recipe = [digest(source), key, size, cfg.get("tuning",{}), requested_seed, 1]
    identity = hashlib.sha256(json.dumps(recipe,sort_keys=True).encode()).hexdigest()
    root = BASE / "tile-cache" / identity
    root.mkdir(parents=True,exist_ok=True)
    seed_file = root / "seed"
    if seed_file.exists():
        cfg["seed"] = int(seed_file.read_text())
    else:
        tmp = root / "seed.tmp"
        tmp.write_text(str(cfg["seed"]))
        tmp.replace(seed_file)
    tile = BASE / "input" / ("chunk-"+identity+".png")
    # Persist subdivision decisions so retry uses the same grid on other hardware.
    side = 1024 if key == "detail" else min(2048, max(384, int(cfg["scale"]*640)))
    plan = root / "grid.json"
    if plan.exists():
        boxes = json.loads(plan.read_text())
    else:
        nx, ny = (width+side-1)//side, (height+side-1)//side
        boxes = [(i*width//nx,j*height//ny,(i+1)*width//nx,(j+1)*height//ny)
                 for j in range(ny) for i in range(nx)]
    parts = []
    while len(parts) < len(boxes):
        index = len(parts)
        x,y,r,b = boxes[index]
        rect = [max(0,x-48),max(0,y-48),min(width,r+48),min(height,b+48)]
        name = f"{x}-{y}-{r}-{b}.png"
        saved = root / name
        checksum = saved.with_suffix(".sha256")
        def progress(label, n, total):
            report(f"已完成 {index}/{len(boxes)} 块 · {label}", index, len(boxes))
        progress("检查缓存",0,0)
        if not (saved.is_file() and checksum.exists() and checksum.read_text()==digest(saved)):
            room(128 << 20)
            try:
                check(progress)
                pixels(root,progress,"crop",str(source),str(tile),size,rect,key=="fast")
                result = render(tile, progress, (rect[2]-rect[0],rect[3]-rect[1]))
                os.replace(BASE / "output" / result, saved)
                checksum.write_text(digest(saved))
            except memory_error:
                if max(r-x,b-y)<=256:
                    raise ValueError("最小分块仍超出显存，释放显存后重试可续跑")
                boxes[index:index+1] = split(boxes[index])
                tmp = root / "grid.tmp"
                tmp.write_text(json.dumps(boxes))
                tmp.replace(plan)
                progress("省显存重试 · 缩小分块",0,0)
                continue
            finally:
                tile.unlink(missing_ok=True)
        parts.append((name,rect))
    room(width*height*4 + (128<<20))
    def merging(label,n,total):
        report(f"已完成 {len(parts)}/{len(parts)} 块 · {label}",len(parts),len(parts))
    check(merging)
    pixels(root,merging,"merge",str(source),size,parts,cfg["alpha"])
    output = BASE / "output"
    number = max((int(p.stem.split("_")[1]) for p in output.glob("Mica_*_.png")
                  if p.stem.split("_")[1].isdigit()), default=0)+1
    name = f"Mica_{number:05d}_.png"
    (root / "result.tmp").replace(output/name)
    cfg["tileCount"] = len(parts)
    return name, root
