import { desktop } from "./desktop";
import { tr } from "./locale";
import { connected } from "./wand";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Brush, Check, Eraser, Undo2, X } from "lucide-react";
type Point = [number, number];
type Stroke = {
  spans?: number[][];
  points: Point[];
  diameter: number;
  erase: boolean;
};
export type MaskDraft = { strokes: Stroke[]; overlay: string; blob: Blob };
type Picture = { src: string; name: string; w: number; h: number };

function ink(c: CanvasRenderingContext2D, s: Stroke, start: number) {
  c.globalCompositeOperation = s.erase ? "destination-out" : "source-over";
  c.fillStyle = c.strokeStyle = "#0cb89b";
  if (s.spans) {
    for (const [x, y, w] of s.spans) c.fillRect(x, y, w, 1);
    return;
  }
  c.lineWidth = s.diameter;
  c.lineCap = c.lineJoin = "round";
  const [x, y] = s.points[start];
  c.beginPath();
  if (s.points.length === 1) {
    c.arc(x, y, s.diameter / 2, 0, Math.PI * 2);
    c.fill();
  } else {
    c.moveTo(x, y);
    for (let i = start + 1; i < s.points.length; i++) c.lineTo(...s.points[i]);
    c.stroke();
  }
}

function renderMask(src: HTMLCanvasElement) {
  const { width: w, height: h } = src;
  const overlay = src.toDataURL("image/png");
  const target = document.createElement("canvas");
  target.width = w;
  target.height = h;
  const out = target.getContext("2d")!;
  // Feather the inner edge. The blur must not expand the selected area.
  out.drawImage(src, 0, 0);
  out.globalCompositeOperation = "destination-in";
  out.filter = "blur(3px)";
  out.drawImage(src, 0, 0);
  out.filter = "none";
  out.globalCompositeOperation = "source-in";
  out.fillStyle = "white";
  out.fillRect(0, 0, w, h);
  out.globalCompositeOperation = "destination-over";
  out.fillStyle = "black";
  out.fillRect(0, 0, w, h);
  return { overlay, target };
}
export async function restoreMask(
  strokes: MaskDraft["strokes"],
  shape: number[],
): Promise<MaskDraft | null> {
  if (!strokes.length) return null;
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = shape;
  const ctx = canvas.getContext("2d")!;
  for (const stroke of strokes) ink(ctx, stroke, 0);
  const { overlay, target } = renderMask(canvas);
  const blob = await new Promise<Blob>((ok, fail) =>
    target.toBlob(
      (b) => (b ? ok(b) : fail(Error("选区恢复失败"))),
      "image/png",
    ),
  );
  return { strokes, blob, overlay };
}

export function LocalEdit({
  photo,
  shape,
  existing,
  apply,
  close,
}: {
  photo: Picture;
  shape: number[];
  existing: MaskDraft | null;
  apply: (m: MaskDraft) => void;
  close: () => void;
}) {
  const [w, h] = shape;
  const layer = useRef<HTMLCanvasElement>(null),
    pointer = useRef<HTMLDivElement>(null);
  const pending = useRef<Stroke | null>(null);
  const [strokes, update] = useState<Stroke[]>(existing?.strokes || []);
  const [wand, setWand] = useState(false),
    [tolerance, setTolerance] = useState(24);
  const [erase, tool] = useState(false),
    [diameter, size] = useState(72);
  const [conceal, hide] = useState(false),
    [saving, save] = useState(false),
    [error, hint] = useState("");
  const dlg = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dlg.current!;
    d.showModal();
    return () => d.close();
  }, []);
  useEffect(() => {
    const c = layer.current!.getContext("2d")!;
    c.clearRect(0, 0, w, h);
    for (const s of strokes) ink(c, s, 0);
  }, [strokes, w, h]);
  function locate(e: PointerEvent<HTMLCanvasElement>): Point {
    const r = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - r.left,
      y = e.clientY - r.top,
      d = (diameter * r.width) / w;
    if (pointer.current)
      Object.assign(pointer.current.style, {
        width: d + "px",
        height: d + "px",
        left: x + "px",
        top: y + "px",
        display: e.pointerType === "touch" ? "none" : "block",
      });
    return [(x * w) / r.width, (y * h) / r.height];
  }
  function down(e: PointerEvent<HTMLCanvasElement>) {
    if (e.button !== 0 || !e.isPrimary || saving || pending.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    hint("");
    if (wand) {
      try {
        const im = e.currentTarget.parentElement!.querySelector("img")!;
        const temp = document.createElement("canvas");
        temp.width = w;
        temp.height = h;
        const ctx = temp.getContext("2d")!,
          ratio = Math.max(w / photo.w, h / photo.h);
        ctx.drawImage(
          im,
          (w - photo.w * ratio) / 2,
          (h - photo.h * ratio) / 2,
          photo.w * ratio,
          photo.h * ratio,
        );
        const [x, y] = locate(e);
        const spans = connected(
          ctx.getImageData(0, 0, w, h).data,
          w,
          h,
          x,
          y,
          tolerance,
        );
        update((list) => [
          ...list,
          { points: [], diameter: 1, erase: false, spans },
        ]);
      } catch (err) {
        hint(err instanceof Error ? err.message : "请重新选择");
      }
      return;
    }
    const s = { points: [locate(e)], diameter, erase };
    pending.current = s;
    ink(e.currentTarget.getContext("2d")!, s, 0);
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary) return;
    const p = locate(e),
      s = pending.current;
    if (!s || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    const start = s.points.length - 1,
      [x, y] = s.points[start];
    if (Math.hypot(x - p[0], y - p[1]) < 0.7) return;
    s.points.push(p);
    ink(e.currentTarget.getContext("2d")!, s, start);
  }
  function finish(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary || !pending.current) return;
    const s = pending.current;
    pending.current = null;
    update((list) => [...list, s]);
  }
  function confirm() {
    const src = layer.current!,
      c = src.getContext("2d")!;
    const rgba = c.getImageData(0, 0, w, h).data;
    if (!rgba.some((a, i) => i % 4 === 3 && a > 160)) {
      hint("请先涂出需要修改的部分");
      return;
    }
    save(true);
    const { overlay, target } = renderMask(src);
    target.toBlob((blob) => {
      if (!dlg.current?.open) return;
      if (blob) apply({ strokes, overlay, blob });
      else {
        save(false);
        hint("选区保存失败，请重试");
      }
    }, "image/png");
  }
  const unconfirmed =
    strokes.length !== (existing?.strokes.length || 0) ||
    strokes.some((s, i) => s !== existing?.strokes[i]);
  useEffect(() => {
    if (!unconfirmed) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    desktop?.postMessage("dirty");
    window.addEventListener("beforeunload", guard);
    return () => {
      desktop?.postMessage("clean");
      window.removeEventListener("beforeunload", guard);
    };
  }, [unconfirmed]);
  function dismiss() {
    if (saving) return;
    if (unconfirmed && !window.confirm(tr("放弃本次未确认的选区修改？")))
      return;
    close();
  }
  function undo() {
    update((list) => list.slice(0, -1));
    hint("");
  }
  return (
    <dialog
      className="retouch"
      aria-label="局部重绘"
      ref={dlg}
      onCancel={(e) => {
        e.preventDefault();
        dismiss();
      }}
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
          e.preventDefault();
          undo();
        }
      }}
    >
      <div className="paintHeading">
        <h2>局部重绘</h2>
        <button aria-label="关闭局部重绘" onClick={dismiss}>
          <X />
        </button>
      </div>
      <p>
        {wand ? "点选相近的连通色块，容差越大范围越广。" : "涂出要修改的部分。"}
        绿色区域会重绘，画布按 {w} × {h} 居中裁切。
      </p>
      <div className="paperArea">
        <div
          className="paper"
          style={{
            aspectRatio: w / h,
            width: "min(100cqw, " + (100 * w) / h + "cqh)",
          }}
        >
          <img src={photo.src} alt="参考图裁切预览" draggable={false} />
          <canvas
            width={w}
            height={h}
            aria-label="绘制选区"
            ref={layer}
            style={{ opacity: conceal ? 0 : 0.57 }}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={finish}
            onLostPointerCapture={finish}
            onPointerCancel={finish}
            onPointerLeave={() => {
              if (pointer.current) pointer.current.style.display = "none";
            }}
          />
          <div ref={pointer} className="penOutline" />
        </div>
      </div>
      <div className="brushRow">
        <button
          className="toolBtn"
          aria-pressed={!wand && !erase}
          onClick={() => {
            tool(false);
            setWand(false);
          }}
        >
          <Brush />
          画笔
        </button>
        <button
          className="toolBtn"
          aria-pressed={!wand && erase}
          onClick={() => {
            tool(true);
            setWand(false);
          }}
        >
          <Eraser />
          橡皮
        </button>
        <button
          className="toolBtn"
          aria-pressed={wand}
          onClick={() => setWand(true)}
        >
          魔棒
        </button>
        {wand ? (
          <>
            <input
              aria-label="色差容差"
              type="range"
              min={0}
              max={100}
              value={tolerance}
              onChange={(e) => setTolerance(+e.target.value)}
            />
            <small>容差 {tolerance}</small>
          </>
        ) : (
          <>
            <input
              aria-label="笔刷直径"
              type="range"
              value={diameter}
              min={8}
              max={200}
              step={2}
              onChange={(e) => size(+e.target.value)}
            />
            <small>{diameter} px</small>
          </>
        )}
        <button
          onClick={undo}
          title="撤销一笔"
          aria-label="撤销一笔"
          disabled={!strokes.length}
        >
          <Undo2 />
        </button>
        <button
          className="tiny"
          onClick={() => {
            update([]);
            hint("");
          }}
          disabled={!strokes.length}
        >
          清空
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="paintFoot">
        <button
          className="tiny"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            hide(true);
          }}
          onPointerUp={() => hide(false)}
          onPointerCancel={() => hide(false)}
          onLostPointerCapture={() => hide(false)}
          onKeyDown={(e) => {
            if (e.key === " ") hide(true);
          }}
          onKeyUp={() => hide(false)}
          onBlur={() => hide(false)}
        >
          按住看原图
        </button>
        <button
          className="primary"
          onClick={confirm}
          disabled={saving || !strokes.length}
        >
          <Check />
          使用选区
        </button>
      </div>
    </dialog>
  );
}
