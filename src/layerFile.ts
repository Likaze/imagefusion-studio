import { fitsPlane, planePixels } from "./imageSize";
import { Patches, type LayerState } from "./patch";
import { crc } from "./png";
// Fixed layout: IFS1, big-endian header length + CRC, JSON, mask bits, RGBA planes.
function bytes(array: Uint8Array | Uint8ClampedArray) {
  return new Uint8Array(
    array.buffer as ArrayBuffer,
    array.byteOffset,
    array.byteLength,
  );
}
export function layersFile(p: Patches) {
  const planes = [bytes(p.ids), ...p.sources.map((s) => bytes(s.rgba))];
  const header = new TextEncoder().encode(
    JSON.stringify({
      w: p.w,
      h: p.h,
      names: p.sources.map((s) => s.name.slice(0, 256)),
      layers: p.layers,
      alpha: p.alpha,
      stack: p.stack,
      order: p.order,
      checks: planes.map(crc),
    }),
  );
  const prefix = new Uint8Array(12),
    view = new DataView(prefix.buffer);
  view.setUint32(0, 0x49465331);
  view.setUint32(4, header.length);
  view.setUint32(8, crc(header));
  return new Blob([prefix, header, ...planes], {
    type: "application/octet-stream",
  });
}
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("图层工程不完整或格式不兼容");
}
export async function readLayers(blob: Blob) {
  check(blob.size >= 12 && blob.size <= 12 + 16384 + planePixels * 21);
  const prefix = new DataView(await blob.slice(0, 12).arrayBuffer());
  const n = prefix.getUint32(4);
  check(prefix.getUint32(0) === 0x49465331 && n <= 16384);
  const header = new Uint8Array(await blob.slice(12, 12 + n).arrayBuffer());
  check(crc(header) === prefix.getUint32(8));
  const { w, h, names, layers, order, alpha, stack, checks } = JSON.parse(
    new TextDecoder().decode(header),
  );
  const count = w * h;
  check(
    Number.isInteger(w) && Number.isInteger(h) && fitsPlane(w, h),
  );
  check(
    Array.isArray(names) &&
      names.length > 0 &&
      names.length <= 5 &&
      names.every((s) => typeof s === "string" && s.length <= 256),
  );
  check(
    blob.size === 12 + n + count * (1 + 4 * names.length) &&
      Array.isArray(checks) &&
      checks.length === names.length + 1,
  );
  check(
    typeof alpha === "boolean" &&
      typeof stack === "boolean" &&
      Array.isArray(order) &&
      order.length === names.length - 1 &&
      new Set(order).size === order.length &&
      order.every((i) => Number.isInteger(i) && i >= 1 && i < names.length),
  );
  check(
    Array.isArray(layers) &&
      layers.length === names.length &&
      layers.every(
        (s: LayerState) =>
          s &&
          Number.isInteger(s.opacity) &&
          s.opacity >= 0 &&
          s.opacity <= 100 &&
          typeof s.visible === "boolean" &&
          ["正常", "正片叠底", "滤色"].includes(s.mode) &&
          [s.x, s.y].every((v) => Number.isInteger(v) && Math.abs(v) <= 128),
      ),
  );
  let offset = n + 12;
  async function plane(i: number, size: number) {
    const a = new Uint8Array(
      await blob.slice(offset, offset + size).arrayBuffer(),
    );
    offset += size;
    check(crc(a) === checks[i]);
    return a;
  }
  const mask = await plane(0, count);
  let total = 0;
  for (const v of mask) {
    check(v < 1 << (names.length - 1));
    if (v) total++;
  }
  async function source(i: number) {
    return {
      name: names[i],
      w,
      h,
      rgba: new Uint8ClampedArray((await plane(i + 1, 4 * count)).buffer),
    };
  }
  const p = new Patches(await source(0));
  for (let i = 1; i < names.length; i++) p.add(await source(i));
  p.ids = mask;
  p.order = order;
  p.total = total;
  p.alpha = alpha;
  p.layers = layers;
  p.stack = stack;
  return p;
}
