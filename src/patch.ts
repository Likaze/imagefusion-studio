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

// Only the assignment map is mutable. Undo swaps the 64px tiles touched by a stroke.
export class Patches {
  sources: Source[];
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
    if (!s.w || !s.h || s.w * s.h > 10000000 || s.rgba.length !== 4 * s.w * s.h)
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
        if (old === id) continue;
        if (x >> 6 !== last) {
          this.tile(x, y);
          last = x >> 6;
        }
        this.total += Number(id !== 0) - Number(old !== 0);
        this.ids[i] = id;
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
          p = 4 * i,
          id = this.ids[i],
          s =
            this.sources[view === "底图" ? 0 : view === "候选图" ? chosen : id]
              .rgba;
        const a = this.alpha && view !== "候选图" ? base[p + 3] : s[p + 3];
        if (view === "来源图" || view === "差异图") {
          const changed =
            a !== base[p + 3] ||
            s[p] !== base[p] ||
            s[p + 1] !== base[p + 1] ||
            s[p + 2] !== base[p + 2];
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
          out[p] = s[p];
          out[p + 1] = s[p + 1];
          out[p + 2] = s[p + 2];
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
      const s = this.sources[this.ids[i]].rgba;
      let diff = false;
      for (let k = i * 4; k < i * 4 + 4; k++) {
        if (back.rgba[k] !== (k % 4 === 3 && this.alpha ? base[k] : s[k]))
          throw Error("像素回读校验失败，已停止导出。");
        if (back.rgba[k] !== base[k]) diff = true;
      }
      if (diff) changed++;
    }
    return { blob, changed, protected: this.ids.length - this.total };
  }
}
