// Keep the buffer budget and ComfyUI ImageScale bounds in sync with engine/image_limits.py.
export const maxEdge = 16384;
export const planePixels = (128 * 1024 ** 2) / 4;
export const pngBytes = 136 * 1024 ** 2;
export const inputHint = "单张长边最多 16384 px，解码后最多 128 MiB（约 3355 万像素）。";
type Size = { w: number; h: number };
export function fitsPlane(w: number, h: number) {
  return w > 0 && h > 0 && Math.max(w, h) <= maxEdge && w * h <= planePixels;
}
export function scalePlan(pics: Size[], mode: "fast" | "detail", factor: number) {
  const native = mode === "fast" && factor === 4;
  const max = Math.floor(1000 * maxEdge / Math.max(...pics.map(p => Math.max(p.w, p.h)))) / 1000;
  const valid = Number.isFinite(factor) && factor >= 1;
  const targets = pics.map(p => ({
    w: Math.round(p.w * factor), h: Math.round(p.h * factor),
  }));
  const edge = targets.findIndex(({w,h}) => Math.max(w,h) > maxEdge);
  const tiny = mode === "detail" && targets.some(({w,h}) => Math.min(w,h) < 2);
  const tooLarge = !native && edge >= 0;
  const heavy = targets.some(({w,h}) => w*h >= (mode === "detail" ? 6e6 : 24e6))
    || (mode === "fast" && pics.some(p => p.w*p.h*16 >= 24e6));
  return { max, valid, edge, tiny, tooLarge, heavy, targets, blocked: !valid || tiny || tooLarge };
}
