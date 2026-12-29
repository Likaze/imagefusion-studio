import { LayerControls } from "./LayerControls";
import { readLayers } from "./layerFile";
import { desktop } from "./desktop";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import {
  ArrowLeft,
  Check,
  Layers2,
  Brush,
  Eraser,
  Download,
  Redo2,
  Undo2,
  Hand,
  Images,
  Plus,
  Minus,
  ShieldCheck,
  ImagePlus,
  LoaderCircle,
} from "lucide-react";
import { fitsPlane, inputHint } from "./imageSize";
import { readPNG } from "./png";
import { colors, Patches, type Source, type View } from "./patch";
type Pic = { src: string; name: string; w: number; h: number; local?: string };
export type Pair = {
  base: Pic;
  variant?: Pic;
  creation: boolean;
  title: string;
};
type Recent = { file: string; label: string };
type Props = {
  pair: Pair;
  recent: Recent[];
  get: (file: string) => Promise<Blob>;
  save: (img: Blob) => Promise<void>;
  close: () => void;
};
async function source(pic: Pic, w: number, h: number, white: boolean) {
  const raw = await (await fetch(pic.src)).blob();
  if (!white && w === pic.w && h === pic.h && raw.type === "image/png") {
    try {
      return { ...(await readPNG(raw)), name: pic.name, exact: true };
    } catch (e) {
      if (!/8 位|透明色键/.test(String(e)) || /动画/.test(String(e))) throw e;
    }
  }
  const image = new Image();
  image.src = pic.src;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  const fill = white ? Math.max(w / pic.w, h / pic.h) : 1;
  const tw = white ? pic.w * fill : w,
    th = white ? pic.h * fill : h;
  if (white) {
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (w - tw) / 2, (h - th) / 2, tw, th);
  const rgba = ctx.getImageData(0, 0, w, h).data;
  canvas.width = canvas.height = 0;
  return { w, h, rgba, name: pic.name, exact: false };
}
function Mini({ src }: { src: Source }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current!,
      t = document.createElement("canvas");
    t.width = src.w;
    t.height = src.h;
    t.getContext("2d")!.putImageData(
      new ImageData(src.rgba as Uint8ClampedArray<ArrayBuffer>, src.w, src.h),
      0,
      0,
    );
    const z = Math.min(c.width / src.w, c.height / src.h);
    c.getContext("2d")!.drawImage(
      t,
      (c.width - z * src.w) / 2,
      (c.height - z * src.h) / 2,
      z * src.w,
      z * src.h,
    );
    t.width = t.height = 0;
  }, [src]);
  return <canvas ref={ref} width="104" height="88" />;
}
export function Pick({ pair, close, save, get, recent }: Props) {
  const [size, resize] = useState<{ w: number; h: number }>(
    pair.variant || pair.base,
  );
  const { w, h } = size;
  const [fromDisk, imported] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null),
    area = useRef<HTMLDivElement>(null),
    screen = useRef<HTMLCanvasElement>(null),
    cursor = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null);
  const [patch, setPatch] = useState<Patches | null>(null),
    [sel, choose] = useState(0),
    [view, setView] = useState<View>("合成图"),
    [hold, setHold] = useState(false),
    [lock, setLock] = useState(true);
  const [diam, setDiam] = useState(
      Math.max(10, Math.min(Math.round(w / 12), 160)),
    ),
    [pan, moveTool] = useState(false),
    [bg, ground] = useState(0);
  const [zoom, setZoom] = useState(0),
    [dx, dy] = useState([0, 0]),
    [bounds, setBounds] = useState([0, 0]);
  const [message, say] = useState(""),
    [error, warn] = useState(""),
    [working, work] = useState(true),
    [dirty, mark] = useState(false),
    [ask, confirmExit] = useState(false);
  const [baseLabel, label] = useState("底图"),
    [, refresh] = useState(0);
  const unsaved = !!(dirty && patch?.total);
  useEffect(() => {
    desktop?.postMessage(unsaved ? "dirty" : "clean");
    return () => desktop?.postMessage("clean");
  }, [unsaved]);
  const lastChoice = useRef(1);
  const pixels = useRef<ImageData | null>(null);
  const drag = useRef<{
    x: number;
    y: number;
    pan: boolean;
    id: number;
  } | null>(null);
  const fit = Math.max(
    0.01,
    Math.min((bounds[0] - 36) / w, (bounds[1] - 36) / h, 1),
  );
  const scale = zoom || fit;
  const xLimit = Math.max(0, (w * scale - bounds[0] + 36) / 2),
    yLimit = Math.max(0, (h * scale - bounds[1] + 36) / 2);
  const clamp = (n: number, max: number) => Math.min(max, Math.max(-max, n));
  const tx = clamp(dx[0], xLimit),
    ty = clamp(dx[1], yLimit);
  const current: View = hold ? (sel === 0 ? "底图" : "候选图") : view;
  const canPaint =
    !pan &&
    !working &&
    !hold &&
    (view === "合成图" || view === "来源图" || view === "差异图");
  function errorMsg(e: unknown) {
    warn(e instanceof Error ? e.message : "处理失败，请检查文件。");
  }
  useEffect(() => {
    let off = false;
    const d = dlg.current!;
    d.showModal();
    const obs = new ResizeObserver(([entry]) =>
      setBounds([entry.contentRect.width, entry.contentRect.height]),
    );
    obs.observe(area.current!);
    (async () => {
      if (!fitsPlane(w, h)) throw Error("局部取用 · " + inputHint);
      const b = await source(
        pair.base,
        w,
        h,
        pair.creation &&
          !!pair.variant &&
          (w !== pair.base.w || h !== pair.base.h),
      );
      if (off) return;
      const p = new Patches(b);
      if (pair.variant) p.add(await source(pair.variant, w, h, false));
      if (off) return;
      label(
        b.exact
          ? "原始像素"
          : pair.creation && pair.variant
            ? "参考图 · 居中裁切"
            : pair.variant
              ? "普通缩放"
              : "浏览器解码",
      );
      pixels.current = new ImageData(w, h);
      choose(p.sources.length - 1);
      setPatch(p);
    })()
      .catch(errorMsg)
      .finally(() => {
        if (!off) work(false);
      });
    return () => {
      off = true;
      obs.disconnect();
      d.close();
      pixels.current = null;
    };
  }, []);
  function draw(x0 = 0, y0 = 0, x1 = w, y1 = h) {
    if (!patch || !screen.current || !pixels.current || x1 <= x0 || y1 <= y0)
      return;
    const img = pixels.current;
    patch.render(img.data, current, sel, x0, y0, x1, y1);
    screen.current
      .getContext("2d")!
      .putImageData(img, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }
  useLayoutEffect(() => {
    draw();
  }, [patch, current, sel, lock]);
  function changed() {
    mark(true);
    say("");
    warn("");
    refresh((n) => n + 1);
  }
  function finish() {
    drag.current = null;
    if (patch?.commit()) changed();
  }
  function history(redo = false) {
    if (!working && !drag.current && patch?.undo(redo)) {
      changed();
      draw();
    }
  }
  function coord(e: PointerEvent<HTMLDivElement>) {
    const r = screen.current!.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * w) / r.width,
      ((e.clientY - r.top) * h) / r.height,
    ];
  }
  function paint(e: PointerEvent<HTMLDivElement>, start = false) {
    if (!patch || !e.isPrimary || working) return;
    const [x, y] = coord(e);
    if (cursor.current) {
      const r = area.current!.getBoundingClientRect(),
        d = diam * scale;
      Object.assign(cursor.current.style, {
        display: canPaint && e.pointerType !== "touch" ? "block" : "none",
        left: e.clientX - r.left + "px",
        top: e.clientY - r.top + "px",
        width: d + "px",
        height: d + "px",
      });
    }
    if (start) {
      if (drag.current || ![0, 1].includes(e.button)) return;
      const shift = !canPaint || e.button === 1;
      if (!shift && !sel && !patch.total)
        return warn(
          patch.sources.length > 1
            ? "请先选择要取用的版本。"
            : "先添加同尺寸改图，再涂出要保留的区域。",
        );
      drag.current = {
        x: shift ? e.clientX - tx : x,
        y: shift ? e.clientY - ty : y,
        pan: shift,
        id: e.pointerId,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const s = drag.current;
    if (!s || s.id !== e.pointerId) return;
    if (s.pan) {
      dy([clamp(e.clientX - s.x, xLimit), clamp(e.clientY - s.y, yLimit)]);
      return;
    }
    if (canPaint) {
      const box = patch.paint(s.x, s.y, x, y, diam / 2, sel);
      draw(...box);
      s.x = x;
      s.y = y;
    }
  }
  function pick(i: number) {
    if (working || drag.current) return;
    if (i) lastChoice.current = i;
    if (patch) patch.eraseLayer = false;
    choose(i);
    setView("合成图");
    moveTool(false);
    warn("");
    setHold(false);
  }
  async function add(load: () => Promise<Blob>, name: string) {
    if (!patch || working) return;
    work(true);
    warn("");
    say("");
    try {
      const blob = await load();
      const next = patch.add({ ...(await readPNG(blob)), name });
      lastChoice.current = next;
      choose(next);
      setView("合成图");
      moveTool(false);
    } catch (e) {
      errorMsg(e);
    } finally {
      work(false);
    }
  }
  async function openFile(f: File) {
    if (
      working ||
      (unsaved && !window.confirm("打开工程将替换当前局部取用画布。继续吗？"))
    )
      return;
    work(true);
    warn("");
    say("");
    try {
      const next = await readLayers(f);
      pixels.current = new ImageData(next.w, next.h);
      resize({ w: next.w, h: next.h });
      setPatch(next);
      label("工程底图");
      imported(true);
      mark(false);
      setLock(next.alpha);
      setZoom(0);
      dy([0, 0]);
      pickAfterLoad(next.sources.length - 1);
    } catch (e) {
      errorMsg(e);
    } finally {
      work(false);
    }
  }
  function pickAfterLoad(i: number) {
    lastChoice.current = i || 1;
    choose(i);
    setView("合成图");
    moveTool(false);
    setHold(false);
  }
  function exit() {
    if (working) return;
    if (dirty && patch?.total) {
      confirmExit(true);
      return;
    }
    close();
  }
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        working ||
        ask ||
        drag.current ||
        e.repeat ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLInputElement && e.target.type === "number")
      )
        return;
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyZ") {
        e.preventDefault();
        history(e.shiftKey);
      } else if ((e.ctrlKey || e.metaKey) && e.code === "KeyY") {
        e.preventDefault();
        history(true);
      } else if (
        e.code === "Space" &&
        !(e.target instanceof HTMLInputElement)
      ) {
        e.preventDefault();
        setHold(true);
      } else if (/^[0-4]$/.test(e.key) && patch?.sources[+e.key]) pick(+e.key);
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") setHold(false);
    };
    const blur = () => {
      setHold(false);
      finish();
    };
    const leave = (e: BeforeUnloadEvent) => {
      if (dirty && patch?.total) e.preventDefault();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    window.addEventListener("beforeunload", leave);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
      window.removeEventListener("beforeunload", leave);
    };
  });
  function magnify(z: number, atX = 0, atY = 0) {
    const next = z ? Math.max(Math.min(fit, 0.1), Math.min(8, z)) : 0;
    dy(
      next
        ? [atX - ((atX - tx) * next) / scale, atY - ((atY - ty) * next) / scale]
        : [0, 0],
    );
    setZoom(next);
  }
  async function deliver(local: boolean) {
    if (!patch || working || !patch.total) return;
    work(true);
    warn("");
    say("正在逐像素回读 PNG…");
    try {
      const result = await patch.export();
      if (local) await save(result.blob);
      else {
        const uri = URL.createObjectURL(result.blob),
          a = document.createElement("a");
        a.download = "ImageFusion-合成-" + w + "x" + h + ".png";
        a.href = uri;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(uri), 30000);
      }
      say(
        (local ? "已存入作品" : "已发起下载") +
          " · 回读通过，选区外 " +
          result.protected.toLocaleString() +
          " 像素一致，实际改变 " +
          result.changed.toLocaleString() +
          " 像素。",
      );
      mark(false);
    } catch (e) {
      say("");
      errorMsg(e);
    } finally {
      work(false);
    }
  }
  const full = (patch?.sources.length || 0) >= 5;
  return (
    <dialog
      className="mix"
      ref={dlg}
      aria-label="局部取用"
      onCancel={(e) => {
        e.preventDefault();
        if (ask) confirmExit(false);
        else exit();
      }}
    >
      <div className="mixHead">
        <button onClick={exit} disabled={working}>
          <ArrowLeft />
          局部取用
        </button>
        <div className="mixTabs">
          {(["合成图", "底图", "候选图", "来源图", "差异图"] as View[]).map(
            (v) => (
              <button
                key={v}
                aria-pressed={current === v}
                onClick={() => {
                  setView(v);
                  setHold(false);
                }}
              >
                {v}
              </button>
            ),
          )}
        </div>
        <span>
          {w} × {h} px
        </span>
      </div>
      <div className="mixLayout">
        <div className="mixMain">
          <div
            ref={area}
            className={"mixArea " + (canPaint ? "drawing" : "panning")}
            onPointerDown={(e) => paint(e, true)}
            onPointerMove={(e) => paint(e)}
            onPointerLeave={() => {
              if (cursor.current) cursor.current.style.display = "none";
            }}
            onPointerUp={finish}
            onPointerCancel={finish}
            onLostPointerCapture={finish}
            onWheel={(e) => {
              if (drag.current) return;
              const r = e.currentTarget.getBoundingClientRect();
              magnify(
                scale * (e.deltaY > 0 ? 0.8 : 1.25),
                e.clientX - r.left - r.width / 2,
                e.clientY - r.top - r.height / 2,
              );
            }}
          >
            <canvas
              ref={screen}
              width={w}
              height={h}
              aria-label="合成画布"
              className={"ground" + bg}
              style={{
                width: w * scale,
                height: h * scale,
                transform:
                  "translate(-50%,-50%) translate(" + tx + "px," + ty + "px)",
                imageRendering: scale >= 2 ? "pixelated" : "auto",
              }}
            />
            {canPaint && <div ref={cursor} className="mixCursor" />}
            {working && (
              <span className="mixWait">
                <LoaderCircle className="spin" />
                处理中
              </span>
            )}
          </div>
          <div className="mixFoot">
            <div className="mixModes">
              <button
                title="撤销 Ctrl+Z"
                aria-label="撤销取用"
                disabled={working || !patch?.before.length}
                onClick={() => history()}
              >
                <Undo2 />
              </button>
              <button
                title="重做 Ctrl+Y"
                aria-label="重做取用"
                disabled={working || !patch?.after.length}
                onClick={() => history(true)}
              >
                <Redo2 />
              </button>
              <button
                aria-pressed={pan}
                title="平移画面"
                onClick={() => moveTool(!pan)}
              >
                <Hand />
              </button>
            </div>
            <div className="mixModes">
              <button
                aria-label="缩小画面"
                onClick={() => magnify(scale * 0.8)}
              >
                <Minus />
              </button>
              <button
                title="原始大小"
                aria-label="100% 查看"
                onClick={() => magnify(1)}
              >
                {Math.round(100 * scale)}%
              </button>
              <button
                aria-label="放大画面"
                onClick={() => magnify(scale * 1.25)}
              >
                <Plus />
              </button>
              <button onClick={() => magnify(0)}>适应</button>
            </div>
            <div className="mixModes">
              {["棋盘底", "白底", "黑底"].map((s, i) => (
                <button
                  title={s}
                  aria-label={s}
                  aria-pressed={bg === i}
                  key={s}
                  onClick={() => ground(i)}
                >
                  <i className={"ground" + i} />
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mixPanel">
          <div className="mixScroll">
            <div className="mixTitle">
              <strong>取用来源</strong>
              <button
                className="tiny"
                disabled={working || full}
                onClick={() => input.current?.click()}
              >
                <ImagePlus />
                添加改图
              </button>
            </div>
            <input
              hidden
              type="file"
              accept="image/png"
              ref={input}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) add(async () => f, f.name);
                e.target.value = "";
              }}
            />
            <p>
              {patch?.sources.length === 1
                ? "先添加一张同尺寸改图，再用画笔留下它的细节。"
                : "选择一个版本，在合成图上涂出想保留的部分。"}
            </p>
            {patch?.sources.map((s, i) => (
              <button
                className="mixSource"
                aria-pressed={i === sel}
                key={i}
                onClick={() => pick(i)}
                disabled={working}
              >
                <Mini src={s} />
                <span>
                  <b>
                    <i style={{ background: colors[i] }} />
                    {i
                      ? String.fromCharCode(64 + i) +
                        " · " +
                        (i === 1 && pair.variant && !fromDisk
                          ? pair.title
                          : "改图")
                      : "底图 · " + baseLabel}
                  </b>
                  <small>{s.name}</small>
                </span>
                {sel === i && <Check />}
              </button>
            ))}
            {patch && (
              <LayerControls
                p={patch}
                sel={sel}
                working={working}
                change={() => {
                  changed();
                  draw();
                }}
                say={say}
                open={openFile}
              />
            )}
            {recent.some(
              (x) => !patch?.sources.some((s) => s.name === x.file),
            ) &&
              !full && (
                <div className="mixRecent">
                  <Images />
                  <select
                    aria-label="从作品添加版本"
                    value=""
                    disabled={working}
                    onChange={(e) => {
                      const file = e.target.value;
                      if (file) add(() => get(file), file);
                    }}
                  >
                    <option value="" disabled>
                      从同尺寸作品添加
                    </option>
                    {recent
                      .filter(
                        (x) => !patch?.sources.some((s) => s.name === x.file),
                      )
                      .map((x) => (
                        <option key={x.file} value={x.file}>
                          {x.label} · {x.file}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            <div className="mixTools">
              <button
                aria-pressed={sel !== 0 && !pan}
                disabled={working || (patch?.sources.length || 0) < 2}
                onClick={() => pick(sel || lastChoice.current)}
              >
                <Brush />
                取用笔
              </button>
              <button aria-pressed={!sel && !pan} onClick={() => pick(0)}>
                <Eraser />
                还原笔
              </button>
            </div>
            <label>
              画笔直径 <b>{diam} px</b>
            </label>
            <input
              aria-label="画笔直径"
              type="range"
              min={2}
              max={Math.max(160, Math.min(640, Math.ceil(w / 3)))}
              value={diam}
              onChange={(e) => setDiam(+e.target.value)}
            />
            <label className="mixLock">
              <input
                type="checkbox"
                checked={lock}
                disabled={working}
                onChange={(e) => {
                  setLock(e.target.checked);
                  if (patch) {
                    patch.alpha = e.target.checked;
                    changed();
                  }
                }}
              />
              锁定底图透明度
            </label>
            <p>
              {current === "来源图"
                ? "彩色标出每个来源，灰色部分来自底图。"
                : current === "差异图"
                  ? "橙红色表示与底图 RGBA 值不同的像素。"
                  : current === "合成图"
                    ? "按住空格预览当前来源，滚轮缩放，中键平移。"
                    : "预览中，切回合成图可以继续涂画。"}
            </p>
            <p>改图需对齐，并使用同尺寸 8 位 RGB 或 RGBA PNG。</p>
          </div>
          <div className="mixSave">
            <div aria-live="polite" className={error ? "mixError" : ""}>
              <ShieldCheck />
              {error ||
                message ||
                "已取用 " +
                  (patch?.total || 0).toLocaleString() +
                  " 像素 · 导出时校验"}
            </div>
            <div className="mixActions">
              <button
                disabled={working || !patch?.total}
                className="bordered"
                onClick={() => deliver(true)}
              >
                <Layers2 />
                存入作品
              </button>
              <button
                disabled={working || !patch?.total}
                className="primary"
                onClick={() => deliver(false)}
              >
                <Download />
                导出 PNG
              </button>
            </div>
          </div>
        </div>
      </div>
      {ask && (
        <div className="overlay">
          <div className="modal" role="alertdialog">
            <h2>离开局部取用？</h2>
            <p>还没有保存这次修改。离开后将清空画笔记录，源文件不受影响。</p>
            <div className="mixActions">
              <button className="bordered" onClick={close}>
                放弃修改
              </button>
              <button
                className="primary"
                autoFocus
                onClick={() => confirmExit(false)}
              >
                继续编辑
              </button>
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
