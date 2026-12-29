import { fitsPlane, inputHint, pngBytes } from "./imageSize";
export type Tag = { text: string; score: number };
// Let the creator opt in to copying compression, blur or overlay artifacts.
export function suggested(tags: Tag[]) {
  return tags
    .filter(
      (t) =>
        t.score >= 0.35 &&
        !/^(blurry|jpeg artifacts|lowres|bad quality|worst quality|watermark|signature|artist name|username|copyright name|english text|chinese text|japanese text|commentary|text|screenshot|border|black border|letterboxed)$/i.test(
          t.text,
        ),
    )
    .slice(0, 22)
    .map((t) => t.text)
    .join(", ");
}
export type Evidence = {
  cells: string[];
  palette: string[];
  words: string[];
  look: number;
};
const limit = 1048576;
async function unpack(data: Uint8Array) {
  const reader = new Blob([new Uint8Array(data)])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"))
    .getReader();
  let n = 0,
    output = "";
  const decoder = new TextDecoder();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.byteLength;
    if (n > limit) {
      await reader.cancel();
      return "";
    }
    output += decoder.decode(value, { stream: true });
  }
  return output + decoder.decode();
}
function decodeText(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}
function positive(value: string) {
  let g: Record<string, any>;
  try {
    g = JSON.parse(value);
  } catch {
    return "";
  }
  if (!g || typeof g !== "object") return "";
  const visited = new Set<string>();
  function visit(link: any): string {
    if (!Array.isArray(link) || visited.size > 100 || visited.has(link[0]))
      return "";
    visited.add(link[0]);
    const n = g[link[0]],
      a = n?.inputs;
    if (!a) return "";
    if (String(n.class_type).startsWith("CLIPTextEncode")) {
      return [
        ...new Set(
          [a.text, a.text_g, a.text_l].filter((x) => typeof x === "string"),
        ),
      ].join(", ");
    }
    return [
      "positive",
      "conditioning",
      "conditioning_1",
      "conditioning_2",
      "conditioning_to",
      "conditioning_from",
    ]
      .map((k) => visit(a[k]))
      .filter(Boolean)
      .join(", ");
  }
  for (const v of Object.values(g) as any[]) {
    if (v?.inputs?.positive) {
      const t = visit(v.inputs.positive);
      if (t.trim()) return t;
    }
  }
  return "";
}
export async function metadata(file: Blob) {
  if (file.size > pngBytes) return null;
  const bytes = new Uint8Array(await file.arrayBuffer()),
    view = new DataView(bytes.buffer);
  if (
    bytes.length < 32 ||
    view.getUint32(0) !== 0x89504e47 ||
    view.getUint32(4) !== 0xd0a1a0a
  )
    return null;
  let checks = 0;
  for (let pos = 8, count = 0; pos + 12 <= bytes.length && count++ < 8192; ) {
    const n = view.getUint32(pos),
      kind = String.fromCharCode(...bytes.subarray(pos + 4, pos + 8));
    if (pos + 12 + n > bytes.length || kind === "IEND") break;
    let chunk = bytes.subarray(pos + 8, pos + 8 + n);
    pos += 12 + n;
    if (!["iTXt", "tEXt", "zTXt"].includes(kind) || chunk.length > limit)
      continue;
    const end = chunk.indexOf(0);
    if (end < 1 || end > 79) continue;
    const key = decodeText(chunk.subarray(0, end)).toLowerCase();
    if (!["prompt", "parameters"].includes(key) || ++checks > 8) continue;
    chunk = chunk.subarray(end + 1);
    try {
      let compressed = false;
      if (kind === "zTXt") {
        compressed = true;
        chunk = chunk.subarray(1);
      }
      if (kind === "iTXt") {
        compressed = chunk[0] === 1;
        chunk = chunk.subarray(2);
        for (let i = 0; i < 2; i++) {
          const j = chunk.indexOf(0);
          if (j < 0) throw Error();
          chunk = chunk.subarray(j + 1);
        }
      }
      const value = compressed ? await unpack(chunk) : decodeText(chunk);
      const text = (
        key === "prompt"
          ? positive(value)
          : key === "parameters"
            ? value.split(/\r?\n(?:Negative prompt:|Steps:)/i)[0]
            : ""
      ).trim();
      if (text)
        return {
          from: key === "prompt" ? "ComfyUI 正向词" : "PNG 生成参数",
          text: text.slice(0, 2400),
          truncated: text.length > 2400,
        };
    } catch {}
  }
  return null;
}
export type Region = { x: number; y: number; width: number; height: number };
export async function raster(src: string, box?: Region) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const W = img.naturalWidth,
    H = img.naturalHeight;
  const sx = Math.floor((box?.x ?? 0) * W),
    sy = Math.floor((box?.y ?? 0) * H),
    w = Math.min(W - sx, Math.max(1, Math.round(W * (box?.width ?? 1)))),
    h = Math.min(H - sy, Math.max(1, Math.round(H * (box?.height ?? 1))));
  if (!fitsPlane(W, H)) throw Error(inputHint);
  const c = document.createElement("canvas");
  c.width = c.height = 448;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, 448, 448);
  const scale = 448 / Math.max(w, h),
    a = Math.round(w * scale),
    b = Math.round(h * scale),
    x = Math.floor((448 - a) / 2),
    y = Math.floor((448 - b) / 2);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, w, h, x, y, Math.max(1, a), Math.max(1, b));
  const pixels = ctx.getImageData(0, 0, 448, 448).data;
  let preview = "";
  if (box) {
    c.width = Math.max(1, a);
    c.height = Math.max(1, b);
    ctx.drawImage(img, sx, sy, w, h, 0, 0, c.width, c.height);
    preview = c.toDataURL();
  }
  c.width = c.height = 96;
  ctx.drawImage(img, sx, sy, w, h, 0, 0, 96, 96);
  return { pixels, preview, stats: ctx.getImageData(0, 0, 96, 96).data };
}
export function infer(
  token: string,
  pixels: Uint8ClampedArray,
  signal: AbortSignal,
): Promise<Tag[]> {
  return new Promise((resolve, reject) => {
    const w = new Worker("/tag-worker.js");
    function stop() {
      clearTimeout(timer);
      w.terminate();
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      stop();
      reject(Error("提词已停止"));
    }
    const timer = setTimeout(() => {
      stop();
      reject(Error("识图超时，请重试"));
    }, 120000);
    signal.addEventListener("abort", abort, { once: true });
    w.onerror = () => {
      stop();
      reject(Error("本地提词未启动，请使用新版 Edge 或 Chrome"));
    };
    w.onmessage = (e) => {
      stop();
      if (e.data.error) reject(Error(e.data.error));
      else resolve(e.data.list);
    };
    w.postMessage({ token, pixels });
  });
}
// Reproducible image measurements, kept apart from WD tags and creative suggestions.
export function inspect(p: Uint8ClampedArray, tags: Tag[]): Evidence {
  let values: number[] = [],
    warm = 0,
    sat = 0,
    edges = 0,
    pairs = 0,
    trans = 0;
  const bins = new Map<number, number[]>();
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] < 128) {
      trans++;
      continue;
    }
    const [r, g, b] = [p[i], p[i + 1], p[i + 2]];
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    values.push(y);
    warm += r - b;
    sat += Math.max(r, g, b) - Math.min(r, g, b);
    if (i % 384 && p[i - 1] > 128) {
      pairs++;
      if (
        Math.abs(
          y - (0.2126 * p[i - 4] + 0.7152 * p[i - 3] + 0.0722 * p[i - 2]),
        ) > 36
      )
        edges++;
    }
    const k = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5),
      q = bins.get(k) ?? [0, 0, 0, 0];
    q[0] += r;
    q[1] += g;
    q[2] += b;
    q[3]++;
    bins.set(k, q);
  }
  if (!values.length) throw Error("图片几乎全透明，请换张图");
  const palette: string[] = [],
    rgb: number[][] = [];
  for (const q of [...bins.values()].sort((a, b) => b[3] - a[3])) {
    const c = q.slice(0, 3).map((v) => Math.round(v / q[3]));
    if (rgb.some((prev) => Math.hypot(...prev.map((n, i) => n - c[i])) < 64))
      continue;
    rgb.push(c);
    palette.push("#" + c.map((n) => n.toString(16).padStart(2, "0")).join(""));
    if (palette.length === 5) break;
  }
  values.sort((a, b) => a - b);
  const n = values.length,
    mid = values[n >> 1],
    range = values[Math.floor(n * 0.94)] - values[Math.floor(n * 0.06)];
  const a = warm / n,
    b = sat / n,
    hard = range > 165,
    fine = edges / Math.max(1, pairs) > 0.13;
  const labels = tags.filter((t) => t.score >= 0.35).map((t) => t.text);
  const has = (r: RegExp) => labels.some((s) => r.test(s));
  const light = has(/backlight/)
    ? ["轮廓逆光", "backlighting"]
    : has(/^sunlight$/)
      ? ["日光", "sunlight"]
      : mid < 82
        ? ["暗调", "low key lighting"]
        : mid > 176
          ? ["明亮高调", "high key lighting"]
          : ["中间调为主", "balanced midtones"];
  const color =
    b < 14
      ? ["近黑白", "near monochrome"]
      : a > 14
        ? ["偏暖", "warm palette"]
        : a < -14
          ? ["偏冷", "cool palette"]
          : ["冷暖平衡", "balanced color palette"];
  const medium = labels.find((t) =>
    /watercolor|oil painting|lineart|pixel art|sketch|traditional media|comic|cel shading|realistic|3d \(artwork\)/.test(
      t,
    ),
  );
  const material = labels.find((t) =>
    /^(metal|lace|silk|denim|leather|glass|wood|fur|paper|velvet|satin|armor|knit sweater)$/.test(
      t,
    ),
  );
  const cells = [
    light[0],
    color[0] + (b > 72 ? " · 鲜明" : b < 34 ? " · 低饱和" : ""),
    fine ? "边缘较密，建议细线" : "边缘较疏，建议大色块",
    medium || "未确定，可选画风",
    hard ? "明暗对比强" : range < 88 ? "明暗对比弱" : "对比适中",
    material || "未识别到明确材质",
  ];
  const look = has(/sunflower/)
    ? 0
    : has(/teacup|tea party/)
      ? 1
      : has(/neon|city lights|night.*rain/)
        ? 2
        : has(/snow/)
          ? 3
          : has(/microphone|concert/)
            ? 4
            : has(/forest|sunbeam/)
              ? 5
              : has(/white background/)
                ? 8
                : has(/mecha/)
                  ? 10
                  : has(/watercolor/)
                    ? 12
                    : has(/pixel art/)
                      ? 21
                      : has(/sketch/)
                        ? 14
                        : has(/train|cityscape|street/)
                          ? 19
                          : b < 14
                            ? 11
                            : mid < 82
                              ? 20
                              : a > 22
                                ? 0
                                : a < -18
                                  ? 18
                                  : b < 38
                                    ? 9
                                    : 6;
  return {
    cells,
    palette,
    look,
    words: [
      light[1],
      color[1],
      hard
        ? "strong tonal contrast"
        : range < 88
          ? "soft contrast"
          : "moderate contrast",
      medium,
      material,
    ].filter(Boolean) as string[],
  };
}
