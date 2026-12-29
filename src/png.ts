// Adapted from PatchPick by PatchPick contributors. MIT. See licenses/PatchPick.txt.
/* Lossless pixel path. The preview canvas never supplies imported samples for export. */
const sig = [137, 80, 78, 71, 13, 10, 26, 10],
  maxPixels = 10000000;
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let j = 0; j < 8; j++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i >>> 0;
});
export function crc(a: Uint8Array) {
  let v = -1;
  for (let b of a) v = (v >>> 8) ^ crcTable[(v ^ b) & 255];
  return (v ^ -1) >>> 0;
}
function chunk(key: string, bytes = new Uint8Array()) {
  let u = new Uint8Array(bytes.length + 12),
    v = new DataView(u.buffer);
  v.setUint32(0, bytes.length);
  u.set(
    [...key].map((c) => c.charCodeAt(0)),
    4,
  );
  u.set(bytes, 8);
  v.setUint32(u.length - 4, crc(u.subarray(4, -4)));
  return u;
}
function requireOK(cond: unknown, msg = "PNG 数据有误或格式未支持。") {
  if (!cond) throw Error(msg);
}
export async function readPNG(file: Blob) {
  requireOK(file.size < 64000000, "单张 PNG 需要小于 64 MB。");
  let u = new Uint8Array(await file.arrayBuffer()),
    v = new DataView(u.buffer);
  requireOK(
    sig.every((b, i) => u[i] === b),
    "请使用 PNG，暂不支持 JPEG 和 WebP。",
  );
  let w = 0,
    h = 0,
    n = 0,
    parts = [],
    ended = false,
    flags = new Set();
  for (let j = 8; j + 12 <= u.length; ) {
    const size = v.getUint32(j),
      end = j + 8 + size;
    requireOK(end + 4 <= u.length);
    const key = String.fromCharCode(...u.subarray(j + 4, j + 8)),
      a = u.subarray(j + 8, end);
    requireOK(
      crc(u.subarray(j + 4, end)) === v.getUint32(end),
      "PNG 校验失败，请更换文件。",
    );
    if (key === "IHDR") {
      requireOK(j === 8 && size === 13);
      w = v.getUint32(j + 8);
      h = v.getUint32(j + 12);
      n = a[9] === 2 ? 3 : 4;
      requireOK(
        w > 0 && h > 0 && w <= 5000 && h <= 5000 && w * h <= maxPixels,
        "单边上限 5000 px，总像素上限 1000 万。",
      );
      requireOK(
        a[8] === 8 && [2, 6].includes(a[9]) && !a[10] && !a[11] && !a[12],
        "仅支持 8 位 RGB 或 RGBA 非交错 PNG。请先转换调色板、灰度、交错或 16 位图片。",
      );
    } else if (key === "IDAT") {
      requireOK(w && parts.length < 65536);
      parts.push(a);
    } else if (key === "IEND") {
      requireOK(!size);
      ended = true;
      break;
    } else if (["sRGB", "cHRM", "gAMA", "iCCP", "cICP"].includes(key)) {
      requireOK(!flags.has(key) && size < 4194304);
      flags.add(key);
    } else if (["acTL", "tRNS", "fcTL", "fdAT"].includes(key))
      throw Error("暂不支持动画或带透明色键的 PNG。");
    else if (key !== "PLTE" && key[0] === key[0].toUpperCase())
      throw Error("暂不支持此 PNG 数据块。");
    j = end + 4;
  }
  requireOK(ended && parts.length && w && h);
  const stride = w * n,
    raw = new Uint8Array(h * (stride + 1));
  const reader = new Blob(parts)
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let off = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (off + value.length > raw.length) {
      await reader.cancel();
      throw Error("PNG 解压长度异常。");
    }
    raw.set(value, off);
    off += value.length;
  }
  requireOK(off === raw.length);
  const rgba = new Uint8ClampedArray(w * h * 4);
  let dst = 0;
  for (let y = 0; y < h; y++) {
    const row = y * (stride + 1),
      f = raw[row];
    requireOK(f <= 4);
    for (let i = 0; i < stride; i++) {
      const p = row + 1 + i;
      const a = i >= n ? raw[p - n] : 0,
        b = y ? raw[p - stride - 1] : 0,
        c = y && i >= n ? raw[p - stride - 1 - n] : 0;
      let t = 0;
      if (f === 1) t = a;
      if (f === 2) t = b;
      if (f === 3) t = (a + b) >> 1;
      if (f === 4) {
        const da = Math.abs(b - c),
          db = Math.abs(a - c),
          dc = Math.abs(a + b - c - c);
        t = da <= db && da <= dc ? a : db <= dc ? b : c;
      }
      raw[p] += t;
      rgba[dst++] = raw[p];
      if (n === 3 && i % 3 === 2) rgba[dst++] = 255;
    }
  }
  return { w, h, rgba };
}
export async function writePNG(w: number, h: number, rgba: Uint8ClampedArray) {
  requireOK(
    Number.isInteger(w) &&
      Number.isInteger(h) &&
      w > 0 &&
      h > 0 &&
      w <= 5000 &&
      h <= 5000 &&
      w * h <= maxPixels &&
      rgba.length === 4 * w * h,
  );
  let hdr = new Uint8Array(13),
    v = new DataView(hdr.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  hdr.set([8, 6], 8);
  const raw = new Uint8Array((4 * w + 1) * h);
  for (let y = 0; y < h; y++) {
    let i = 4 * w * y,
      k = i + y;
    raw[k++] = 1;
    for (let x = 0; x < 4 * w; x++, k++, i++)
      raw[k] = rgba[i] - (x >= 4 ? rgba[i - 4] : 0);
  }
  const data = await new Response(
    new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate")),
  ).arrayBuffer();
  return new Blob(
    [
      new Uint8Array(sig),
      chunk("IHDR", hdr),

      chunk("IDAT", new Uint8Array(data)),
      chunk("IEND"),
    ],
    { type: "image/png" },
  );
}
