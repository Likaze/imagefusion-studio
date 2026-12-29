import { fitsPlane } from "./imageSize";
import { readPNG, writePNG } from "./png";

export type Source = {
  w: number;
  h: number;
  rgba: Uint8ClampedArray;
  name: string;
};
export type View = "合成图" | "底图" | "来源图" | "差异图" | "候选图";
export const colors = ["#99a9a3", "#00b694", "#f7a64c", "#8b85fc", "#f37499"];
const TILE = 64;
type Stroke = Map<number, Uint8Array>;

export type Blend = "正常" | "正片叠底" | "滤色";
export type LayerState = {
  opacity: number;
  visible: boolean;
  mode: Blend;
  x: number;
  y: number;
};
function initial(): LayerState {
  return { opacity: 100, visible: true, mode: "正常", x: 0, y: 0 };
}
// Each pixel holds up to four mask bits. Brush history swaps only touched tiles.
export class Patches {
  sources: Source[];
  layers: LayerState[] = [initial()];
  order: number[] = [];
  stack = false;
  eraseLayer = false;
  ids: Uint8Array;
  before: Stroke[] = [];
  after: Stroke[] = [];
  touched: Stroke = new Map();
  w: number;
  h: number;
  total = 0;
  alpha = true;
  constructor(s: Source) {
    this.w = s.w;
    this.h = s.h;
    if (!fitsPlane(s.w, s.h) || s.rgba.length !== 4 * s.w * s.h)
      throw Error("无效的底图");
    this.ids = new Uint8Array(s.w * s.h);
    this.sources = [s];
  }
  add(s: Source) {
    if (
      s.w !== this.w ||
      s.h !== this.h ||
      s.rgba.length !== this.ids.length * 4
    )
      throw Error(
        "需要 " + this.w + " × " + this.h + " 的同尺寸改图，未缩放或裁切。",
      );
    if (this.sources.length >= 5) throw Error("每张底图最多添加 4 个版本");
    this.order.push(this.sources.length);
    this.layers.push(initial());
    return this.sources.push(s) - 1;
  }
  tile(x: number, y: number) {
    const left = x - (x % TILE),
      top = y - (y % TILE),
      k = top * this.w + left;
    if (!this.touched.has(k)) {
      const data = new Uint8Array(TILE * TILE),
        width = Math.min(TILE, this.w - left);
      for (let j = 0; j < TILE && top + j < this.h; j++) {
        const i = k + j * this.w;
        data.set(this.ids.subarray(i, i + width), j * TILE);
      }
      this.touched.set(k, data);
    }
  }
  // Distance to a closed segment gives a gap-free brush even for fast pointer events.
  paint(ax: number, ay: number, bx: number, by: number, r: number, id: number) {
    if (!Number.isInteger(id) || !this.sources[id]) throw Error("请选择来源");
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r)),
      x1 = Math.min(this.w, Math.ceil(Math.max(ax, bx) + r));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r)),
      y1 = Math.min(this.h, Math.ceil(Math.max(ay, by) + r));
    const dx = bx - ax,
      dy = by - ay,
      l = dx * dx + dy * dy || 1;
    for (let y = y0; y < y1; y++) {
      let last = -1;
      for (let x = x0; x < x1; x++) {
        const u = x + 0.5 - ax,
          v = y + 0.5 - ay,
          t = Math.min(1, Math.max(0, (u * dx + v * dy) / l));
        if ((u - t * dx) ** 2 + (v - t * dy) ** 2 > r * r) continue;
        const i = y * this.w + x,
          old = this.ids[i];
        const bit = 1 << (id - 1);
        const next =
          id === 0
            ? 0
            : this.eraseLayer
              ? old & ~bit
              : this.stack
                ? old | bit
                : bit;
        if (old === next) continue;
        if (x >> 6 !== last) {
          this.tile(x, y);
          last = x >> 6;
        }
        this.total += Number(next !== 0) - Number(old !== 0);
        this.ids[i] = next;
      }
    }
    return [x0, y0, x1, y1] as const;
  }
  commit() {
    if (!this.touched.size) return false;
    this.before.push(this.touched);
    this.touched = new Map();
    this.after = [];
    let count = this.before.reduce((a, b) => a + b.size, 0);
    while (this.before.length > 1 && (this.before.length > 80 || count > 8192))
      count -= this.before.shift()!.size;
    return true;
  }
  undo(redo = false) {
    this.commit();
    const patch = (redo ? this.after : this.before).pop();
    if (!patch) return false;
    for (const [k, tile] of patch) {
      const w = Math.min(TILE, this.w - (k % this.w));
      for (let y = 0; y < TILE && k + y * this.w < this.ids.length; y++) {
        for (let x = 0; x < w; x++) {
          const i = k + y * this.w + x,
            j = y * TILE + x,
            id = this.ids[i];
          this.total += Number(tile[j] !== 0) - Number(id !== 0);
          this.ids[i] = tile[j];
          tile[j] = id;
        }
      }
    }
    (redo ? this.before : this.after).push(patch);
    return true;
  }
  render(
    out: Uint8ClampedArray,
    view: View,
    chosen: number,
    x0 = 0,
    y0 = 0,
    x1 = this.w,
    y1 = this.h,
  ) {
    const base = this.sources[0].rgba,
      palette = colors.map((s) => parseInt(s.slice(1), 16));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * this.w + x,
          p = i * 4;
        let r = base[p],
          g = base[p + 1],
          b = base[p + 2],
          a = base[p + 3],
          id = 0;
        const candidate = view === "候选图";
        const mask =
          view === "底图"
            ? 0
            : candidate
              ? chosen
                ? 1 << (chosen - 1)
                : 0
              : this.ids[i];
        if (mask)
          for (let index = 0; index < this.order.length; index++) {
            const k = this.order[index];
            if (!(mask & (1 << (k - 1)))) continue;
            const layer = this.layers[k];
            if (!candidate && (!layer.visible || !layer.opacity)) continue;
            const sx = x - layer.x,
              sy = y - layer.y;
            if (sx < 0 || sy < 0 || sx >= this.w || sy >= this.h) continue;
            const q = (sy * this.w + sx) * 4,
              s = this.sources[k].rgba;
            id = k;
            if (candidate) {
              r = s[q];
              g = s[q + 1];
              b = s[q + 2];
              a = s[q + 3];
              break;
            }
            const t = layer.opacity / 100;
            r = blend(r, s[q], layer.mode, t);
            g = blend(g, s[q + 1], layer.mode, t);
            b = blend(b, s[q + 2], layer.mode, t);
            if (!this.alpha) a = Math.round(a + (s[q + 3] - a) * t);
          }
        if (view === "来源图" || view === "差异图") {
          const changed =
            a !== base[p + 3] ||
            r !== base[p] ||
            g !== base[p + 1] ||
            b !== base[p + 2];
          const c =
            view === "来源图" ? (id ? palette[id] : 0) : changed ? 0xf97360 : 0;
          if (c) {
            out[p] = c >> 16;
            out[p + 1] = (c >> 8) & 255;
            out[p + 2] = c & 255;
            out[p + 3] = 255;
          } else {
            out[p] =
              out[p + 1] =
              out[p + 2] =
                Math.round(
                  (base[p] * 0.3 + base[p + 1] * 0.6 + base[p + 2] * 0.1) *
                    0.48 +
                    20,
                );
            out[p + 3] = base[p + 3];
          }
        } else {
          out[p] = r;
          out[p + 1] = g;
          out[p + 2] = b;
          out[p + 3] = a;
        }
      }
    }
  }
  async export() {
    const rgba = new Uint8ClampedArray(this.ids.length * 4);
    this.render(rgba, "合成图", 0);
    const blob = await writePNG(this.w, this.h, rgba);
    const back = await readPNG(blob);
    const base = this.sources[0].rgba;
    let changed = 0;
    if (back.w !== this.w || back.h !== this.h) throw Error("尺寸校验失败");
    for (let i = 0; i < this.ids.length; i++) {
      let diff = false;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        if (
          back.rgba[k] !== rgba[k] ||
          ((!this.ids[i] || (this.alpha && k % 4 === 3)) &&
            back.rgba[k] !== base[k])
        )
          throw Error("像素回读校验失败，已停止导出。");
        if (back.rgba[k] !== base[k]) diff = true;
      }
      if (diff) changed++;
    }
    return { blob, changed, protected: this.ids.length - this.total };
  }
}

function blend(d: number, s: number, mode: Blend, t: number) {
  const v =
    mode === "正常"
      ? s
      : mode === "正片叠底"
        ? (d * s) / 255
        : 255 - ((255 - d) * (255 - s)) / 255;
  return Math.round(d + (v - d) * t);
}

// Fixed-cost sampling. A poor or ambiguous match leaves the layer unchanged.
export function align(base: Source, source: Source) {
  const { w, h } = base,
    limit = Math.min(16, Math.floor(Math.min(w, h) / 5));
  if (limit < 1) return null;
  const stepx = Math.max(1, Math.floor(w / 29)),
    stepy = Math.max(1, Math.floor(h / 29));
  function error(dx: number, dy: number) {
    let sum = 0;
    for (let y = limit; y < h - limit; y += stepy)
      for (let x = limit; x < w - limit; x += stepx) {
        const a = 4 * (y * w + x),
          b = 4 * ((y - dy) * w + x - dx);
        for (let c = 0; c < 4; c++)
          sum += Math.abs(base.rgba[a + c] - source.rgba[b + c]);
      }
    return sum;
  }
  const start = error(0, 0);
  if (!start) return null;
  let best = start,
    second = Infinity,
    x = 0,
    y = 0;
  for (let j = -limit; j <= limit; j++)
    for (let i = -limit; i <= limit; i++) {
      if (!i && !j) continue;
      const score = error(i, j);
      if (score < best) {
        second = best;
        best = score;
        x = i;
        y = j;
      } else if (score < second) second = score;
    }
  return best < 0.9 * start && best < 0.985 * second ? { x, y } : null;
}
