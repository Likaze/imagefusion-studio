import {Board,type BoardLayout} from "./Board";
import {Rack,useMixerSession} from "./Rack";
import {AnimeMix} from "./AnimeMix";
import { fitsPlane, inputHint, pngBytes, scalePlan } from "./imageSize";
import { CustomSize, SizeHint, kreaSizes, kreaModels, referenceSize, type Variant } from "./Krea";
import { PreviewCache } from "./thumbCache";
import { language, tr, type Language } from "./locale";
import { Regions, type Area } from "./Regions";
import { Guidance, type Guide, type Resources } from "./Guidance";
import { Projects, selectionId, type ProjectControls, type Slot } from "./Projects";
import { QueuePanel, type QueueInfo } from "./Queue";
import { ListOrdered } from "lucide-react";
import { Maintenance, type Report } from "./Maintenance";
import { desktop } from "./desktop";
import {
  WorkflowDialog,
  ModeChoice,
  defaults,
  type Tuning,
  type FlowDraft,
  type Engine,
} from "./Workflow";
import { Words } from "./Words";
import { Pick, type Pair } from "./Pick";
import { Workflow, Bookmark, Layers2 } from "lucide-react";
import { Presets, type Recipe } from "./Presets";
import { LocalEdit, MaskDraft, restoreMask } from "./LocalEdit";
import { Brush } from "lucide-react";
import { Looks, Reader, Mixer, Layer, LibraryHints } from "./assist";
import { styles, compose } from "./styles";
import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Aperture,
  ArrowRight,
  ChevronRight,
  ChevronsLeftRight,
  Check,
  CircleHelp,
  CloudDownload,
  Columns2,
  Cpu,
  Download,
  FileImage,
  FolderOpen,
  ImagePlus,
  Images,
  Layers,
  LoaderCircle,
  Minus,
  Plus,
  Power,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Scan,
  WandSparkles,
  X,
  Zap,
  Sun,
  Moon,
  Palette,
  ScanText,
  Archive,
  SlidersHorizontal,
  ChevronDown,
  Star,
  Trash2,
  Copy,
} from "lucide-react";
type Key = "tagger" | "fast" | "detail" | "anime" | Variant | "kreaStyle";
type Page = "enhance" | "create" | "models" | "gallery";
type Dialog =
  | Key
  | "queue"
  | "consent"
  | "replaceRef"
  | "runtime"
  | "settings"
  | "help"
  | "exit"
  | "offline"
  | null;
type Pic = { src: string; name: string; w: number; h: number; local?: string };
type Model = {
  title: string;
  precision: string;
  source: string;
  ready: boolean;
  files: { file: string; size: number; sha256: string }[];
};
type Entry = {
  previewVersion?: string;
  token?: string;
  areas?: import("./Regions").Area[];
  guide?: Guide;
  refine?: boolean;
  origin?: string;
  tuning?: Tuning;
  seconds?: number;
  masked?: boolean;
  compact?: boolean;
  rescue?: boolean;
  group?: string;
  style?: number;
  draft?: string;
  lighting?: boolean;
  denoise?: number;
  negative?: string;
  star?: boolean;
  layers?: Layer[];
  inputSize?: number[];
  styleCount?: number;
  file: string;
  key: Key | "mix";
  seed: number;
  prompt?: string;
  shape?: number[];
  scale?: number;
  lora?: string;
  strength?: number;
};
type RunStat = {
  shape?: number[];
  variant?: string;
  refs?: number;
  control?: boolean;
  adapter?: boolean;
  styleRef?: boolean;
  version: string;
  key: Key;
  mode: string;
  duration: number;
  completed: number;
  state: string;
  gpuSamples: number;
  samples: number;
  ramPeak?: number;
  vramPeak?: number;
  retry: boolean;
  started: number;
};
type Status = {
  language: Language;
  resources: Resources;
  runs: RunStat[];
  pro: boolean;
  compact: boolean;
  diagnostics: null | {
    cuda: string;
    gpu: string;
    torch: string;
    sm: string;
    missing: Record<string, string[]>;
  };
  plans: Record<
    Key | "runtime",
    { download: number; resume: number; required: number; problem: string }
  >;
  dark: boolean;
  runtime: boolean;
  hardware: {
    gpu: string;
    vram: number;
    vfree: number;
    ram: number;
    free: number;
    disk: number;
    windows: boolean;
  };
  packs: Record<Key, Model>;
  gallery: Entry[];
  loras: string[];
  loraSizes: Record<string, number>;
  hints: LibraryHints;
};
type Job = {
  queue?: QueueInfo;
  report?: Report;
  withModel?: Key;
  files?: string[];
  state: string;
  label: string;
  action?: string;
  key?: Key | "runtime";
  file?: string;
  done?: number;
  total?: number;
  id?: string;
};
const pages = [
  ["enhance", "增强", Scan],
  ["create", "创作", WandSparkles],
  ["models", "模型", Layers],
  ["gallery", "作品", Images],
] as const;
const example: Pic = {
  src: "before.png",
  name: "夏夜花火.png",
  w: 768,
  h: 517,
};
const exampleResult: Pic = {
  src: "after.png",
  name: "夏夜花火-2x.png",
  w: 1536,
  h: 1034,
};
const token = location.hash.slice(1) || sessionStorage.getItem("mica") || "";
if (location.hash) {
  sessionStorage.setItem("mica", token);
  history.replaceState(null, "", location.pathname);
}
// The local desktop owner watches the lifetime of this response. It works
// when a background tab throttles timers or Edge hands off to another process.
function keepWindow() {
  let ctrl: AbortController | undefined,
    timer = 0,
    paused = false;
  async function connect() {
    if (paused || !token) return;
    const c = (ctrl = new AbortController());
    try {
      const res = await fetch("/window", {
        headers: { "X-Mica": token },
        signal: c.signal,
        cache: "no-store",
      });
      if (!res.ok || res.status === 204 || !res.body) return;
      const reader = res.body.getReader();
      while (!(await reader.read()).done) {}
    } catch {}
    if (!paused && !c.signal.aborted) timer = window.setTimeout(connect, 400);
  }
  function leave() {
    paused = true;
    window.clearTimeout(timer);
    ctrl?.abort();
  }
  window.addEventListener("pagehide", leave);
  window.addEventListener("pageshow", () => {
    if (paused) {
      paused = false;
      void connect();
    }
  });
  void connect();
  return leave;
}
const releaseWindow = keepWindow();
const fmt = (n: number) =>
  n > 1e9 ? (n / 1e9).toFixed(2) + " GB" : (n / 1e6).toFixed(1) + " MB";
const size = (m: Model) => fmt(m.files.reduce((a, b) => a + b.size, 0));
const gib = (n: number) => (n ? (n / 1073741824).toFixed(1) + " GB" : "未识别");
const desc = {
  tagger: "从插画推测标签，单独运行，不占用显卡推理引擎",
  fast: "动漫线条与色块，优先保留原画",
  detail: "补全细节，可能改变五官或纹理",
  anime: "二次元绘画，支持参考图和 LoRA",
  krea: "文生图 · 图生图 · 重绘", kreaStyle: "画风参考专用 LoRA",
  kreaInt8: "画风参考示例使用此精度",
  kreaMX: "可选精度", kreaFP8: "可选精度", kreaFP8Plain: "可选精度", kreaBF16: "可选精度",
};
async function api(path: string, body?: unknown) {
  const res = await fetch("/" + path, {
    headers: {
      "X-Mica": token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw Error((await res.json()).error || "请重新运行 Start.cmd 打开工作室");
  return res;
}
async function call(path: string, data?: unknown) {
  return (await api(path, data)).json();
}
async function picture(src: string, name: string): Promise<Pic> {
  let im = new Image();
  im.src = src;
  await im.decode();
  return { src, name, w: im.naturalWidth, h: im.naturalHeight };
}
async function projectImage(id: string) {
  const url = URL.createObjectURL(await (await api("project-image/" + id)).blob());
  try {
    return await picture(url, "工程参考图");
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}
async function output(file: string): Promise<Pic> {
  const blob = await (await api("output/" + file)).blob();
  const src = URL.createObjectURL(blob);
  try {
    return { ...(await picture(src, file)), local: file };
  } catch (e) {
    URL.revokeObjectURL(src);
    throw e;
  }
}
function asPNG(pic: Pic, white = false, crop?: number[]) {
  const im = new Image();
  im.src = pic.src;
  return im.decode().then(() => {
    let canvas = document.createElement("canvas");
    canvas.width = crop?.[0] ?? pic.w;
    canvas.height = crop?.[1] ?? pic.h;
    const ctx = canvas.getContext("2d")!;
    if (white) {
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    const f = Math.max(canvas.width / pic.w, canvas.height / pic.h);
    ctx.drawImage(
      im,
      (canvas.width - pic.w * f) / 2,
      (canvas.height - pic.h * f) / 2,
      pic.w * f,
      pic.h * f,
    );
    return new Promise<Blob>((ok, fail) =>
      canvas.toBlob((b) => {
        canvas.width = canvas.height = 0;
        if (b) ok(b);
        else fail(Error("图片转换失败"));
      }, "image/png"),
    );
  });
}
async function stage(pic: Pic, white = false, crop?: number[]) {
  return stageBlob(await asPNG(pic, white, crop));
}
async function stageBlob(body: Blob, route = "/stage") {
  const r = await fetch(route, {
    method: "POST",
    headers: { "X-Mica": token },
    body,
  });
  const j = await r.json();
  if (!r.ok) throw Error(j.error || "暂存失败");
  return j.id;
}
async function batchZip(id: string) {
  const src = URL.createObjectURL(await (await api("batch/" + id)).blob());
  const a = document.createElement("a");
  a.href = src;
  a.download = "ImageFusion-" + id + ".zip";
  a.click();
  setTimeout(() => URL.revokeObjectURL(src), 30000);
}
// Bound large decodes. Only the small thumbnail URL stays in the gallery.
let previewLoads = 0;
const previews: Array<() => void> = [];
async function thumbnail(file: string, signal: AbortSignal) {
  if (previewLoads >= 2)
    await new Promise<void>((resolve) => previews.push(resolve));
  previewLoads++;
  try {
    signal.throwIfAborted();
    const res = await fetch(file.startsWith("trash/") ? "/" + file : "/output/" + file, {
      headers: { "X-Mica": token },
      signal,
    });
    if (!res.ok) throw Error("图片不可用");
    const raw = await res.blob();
    const header = new DataView(await raw.slice(16, 24).arrayBuffer());
    const w = header.getUint32(0),
      h = header.getUint32(4),
      k = Math.min(1, 448 / Math.max(w, h));
    if (!w || !h || w * h > 0x7fffffff / 4) throw Error("图片过大");
    if (k === 1) return raw;
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    const bitmap = await createImageBitmap(raw, {
      resizeWidth: c.width,
      resizeHeight: c.height,
      resizeQuality: "medium",
    });
    try {
      signal.throwIfAborted();
      c.getContext("2d")!.drawImage(bitmap, 0, 0);
      return await new Promise<Blob>((resolve, reject) =>
        c.toBlob(
          (b) => (b ? resolve(b) : reject(Error("缩略图生成失败"))),
          "image/webp",
          0.85,
        ),
      );
    } finally {
      bitmap.close();
      c.width = c.height = 0;
    }
  } finally {
    previewLoads--;
    previews.shift()?.();
  }
}
const previewCache = new PreviewCache();
function Thumbnail({ file, version }: { file: string; version?: string }) {
  const [url, set] = useState("");
  useEffect(() => {
    let off = false,
      src = "";
    const controller = new AbortController();
    const el = document.getElementById(file)!;
    const io = new IntersectionObserver(async (entries) => {
      if (entries[0].isIntersecting) {
        io.disconnect();
        try {
          const key = file + "@" + version;
          const cached = version ? previewCache.get(key) : undefined;
          const blob = cached ?? (await thumbnail(file, controller.signal));
          if (!off && !cached && version) previewCache.put(key, blob);
          if (!off) {
            src = URL.createObjectURL(blob);
            set(src);
          }
        } catch {}
      }
    });
    io.observe(el);
    return () => {
      off = true;
      controller.abort();
      io.disconnect();
      if (src) URL.revokeObjectURL(src);
    };
  }, [file, version]);
  return <div id={file}>{url && <img src={url} />}</div>;
}
function useHoldOriginal(enabled: boolean) {
  const [hold, setHold] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const up = () => setHold(false);
    const down = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !(e.target as Element).closest(
          "button,input,select,summary,textarea,a",
        ) &&
        !document.querySelector(".overlay,dialog[open]")
      ) {
        e.preventDefault();
        setHold(true);
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", up);
    };
  }, [enabled]);
  return enabled && hold;
}

// Keep both images mounted at the same scale, including while switching.
function CreatedImage({ art, reference }: { art: Pic; reference: Pic | null }) {
  const held = useHoldOriginal(!!reference);
  const [pressed, press] = useState(false);
  useEffect(() => {
    const release = () => press(false);
    window.addEventListener("blur", release);
    return () => window.removeEventListener("blur", release);
  }, []);
  const showSource = !!reference && (held || pressed);
  return (
    <div
      className={"crop createdImage" + (reference ? " comparable" : "")}
      style={{
        aspectRatio: art.w / art.h,
        width: "min(97%, " + art.w + "px, " + (97 * art.w) / art.h + "cqh)",
      }}
      onPointerDown={(e) => {
        if (!reference || !e.isPrimary || e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press(true);
      }}
      onPointerUp={() => press(false)}
      onLostPointerCapture={() => press(false)}
      onPointerCancel={() => press(false)}
    >
      <img src={art.src} draggable={false} alt="生成结果" />
      {reference && (
        <img
          src={reference.src}
          alt="重绘前"
          draggable={false}
          style={{ visibility: showSource ? "visible" : "hidden" }}
        />
      )}
      {showSource && <span className="tag l">参考图</span>}
    </div>
  );
}
function Canvas({
  before,
  after,
  sample,
  change,
}: {
  before: Pic;
  after: Pic | null;
  sample: boolean;
  change: () => void;
}) {
  const [pos, setPos] = useState(sample ? 51 : 43),
    [zoom, setZoom] = useState(1),
    [split, setSplit] = useState(true);
  const [pan, setPan] = useState([0, 0]),
    area = useRef<HTMLDivElement>(null);
  const drag = useRef<number[] | null>(null);
  function reset() {
    setZoom(1);
    setPan([0, 0]);
  }
  useEffect(() => {
    reset();
    setPos(sample ? 51 : 43);
    setSplit(true);
  }, [before.src, after?.src, sample]);
  function move(e: React.PointerEvent) {
    if (!area.current || !drag.current) return;
    let box = area.current.getBoundingClientRect(),
      [x, y, a, b] = drag.current;
    if (drag.current.length && zoom > 1) {
      const limit = (n: number, l: number) => Math.min(l, Math.max(-l, n));
      setPan([
        limit(a + e.clientX - x, (box.width * (zoom - 1)) / 2),
        limit(b + e.clientY - y, (box.height * (zoom - 1)) / 2),
      ]);
    } else if (split && after)
      setPos(
        Math.max(1, Math.min(99, (100 * (e.clientX - box.left)) / box.width)),
      );
  }
  const hold = useHoldOriginal(!!after);
  const compare = !!after && split && !hold;
  const transform =
    "translate(" + pan[0] + "px," + pan[1] + "px) scale(" + zoom + ")";
  return (
    <>
      <div className="viewport">
        <div
          ref={area}
          className={
            "frame " + (compare ? "split " : "") + (zoom > 1 ? "pan" : "")
          }
          style={{
            aspectRatio: before.w / before.h,
            width: "min(100%, " + (100 * before.w) / before.h + "cqh)",
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current =
              zoom > 1 && !(e.target as Element).closest(".divider")
                ? [e.clientX, e.clientY, ...pan]
                : [];
            move(e);
          }}
          onPointerMove={move}
          onLostPointerCapture={() => (drag.current = null)}
          onPointerUp={() => (drag.current = null)}
        >
          <img
            style={{ transform }}
            draggable={false}
            src={hold ? before.src : after?.src || before.src}
          />
          {compare && (
            <>
              <div
                className="absolute inset-0"
                style={{ clipPath: "inset(0 " + (100 - pos) + "% 0 0)" }}
              >
                <img style={{ transform }} draggable={false} src={before.src} />
              </div>
              <span className="tag l">{sample ? "输入图" : "原图"}</span>
              <span className="tag r">{sample ? "超分 2×" : "增强后"}</span>
              <div
                className="divider"
                role="slider"
                tabIndex={0}
                aria-label="对比滑块"
                aria-valuenow={Math.round(pos)}
                aria-valuemin={1}
                aria-valuemax={99}
                onKeyDown={(e) => {
                  if (e.key.startsWith("Arrow"))
                    setPos(
                      Math.max(
                        1,
                        Math.min(99, pos + (e.key === "ArrowLeft" ? -3 : 3)),
                      ),
                    );
                }}
                style={{ left: pos + "%" }}
              >
                <span>
                  <ChevronsLeftRight size={18} />
                </span>
              </div>
            </>
          )}
        </div>
      </div>
      <div className="dock">
        <button
          aria-label="缩小"
          disabled={zoom === 1}
          onClick={() => {
            reset();
            setZoom(Math.max(1, zoom - 0.5));
          }}
        >
          <Minus />
        </button>
        <button onClick={reset}>{zoom === 1 ? "适应" : zoom + "×"}</button>
        <button
          aria-label="放大"
          disabled={zoom >= 4}
          onClick={() => setZoom(zoom + 0.5)}
        >
          <Plus />
        </button>
        <i />
        <button
          onClick={() => setSplit(!split)}
          className={compare ? "on" : ""}
          disabled={!after}
        >
          <Columns2 /> 对比
        </button>
        <i />
        <button onClick={change}>
          <ImagePlus /> 换图
        </button>
      </div>
    </>
  );
}
function artLabel(h: Entry, st: Status) {
  return h.key === "mix"
    ? "局部合成"
    : h.refine
      ? "分块精修"
      : h.masked
        ? "局部重绘"
        : st.packs[h.key]?.title || "本地图片";
}
function sameSize(entry: Entry, w: number, h: number) {
  const shape =
    entry.scale &&
    entry.inputSize &&
    (entry.key === "fast" || entry.key === "detail")
      ? entry.inputSize.map((v) => Math.round(v * entry.scale!))
      : entry.shape;
  return shape?.[0] === w && shape?.[1] === h;
}
function profile(key: Engine, shape: number[]) {
  return key === "anime" && shape[0] === 512 && shape[1] === 512 ? "draft" : key;
}
function GalleryView({
  remove,
  entry,
  close,
  edit,
  disabled,
}: {
  remove: () => Promise<void>;
  entry: Entry;
  close: () => void;
  edit: () => Promise<void>;
  disabled: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [pic, set] = useState<Pic | null>(null);
  const [error, fail] = useState(false);
  const [opening, start] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let alive = true,
      url = "";
    output(entry.file)
      .then((p) => {
        if (!alive) URL.revokeObjectURL(p.src);
        else {
          url = p.src;
          set(p);
        }
      })
      .catch(() => fail(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
      el.close();
    };
  }, [entry.file]);
  return (
    <dialog
      ref={ref}
      className="modal artPreview"
      aria-label="作品预览"
      onCancel={(e) => {
        e.preventDefault();
        if (!opening) close();
      }}
    >
      <button
        className="close"
        disabled={opening}
        onClick={close}
        aria-label="关闭预览"
      >
        <X />
      </button>
      <h2>作品预览</h2>
      {pic ? (
        <img src={pic.src} alt={entry.file} />
      ) : (
        <p>{error ? "作品无法读取" : "读取中…"}</p>
      )}
      {entry.draft && <p data-raw="true">{entry.draft}</p>}
      <div className="maintRow">
        <button className="bordered deleteArt" disabled={opening} onClick={async () => {
          start(true);
          try { await remove(); } finally { start(false); }
        }}><Trash2 />删除作品</button>
        <button className="bordered" disabled={opening} onClick={close}>
          返回作品
        </button>
        <button
          className="bordered"
          disabled={disabled || !pic || opening}
          onClick={async () => {
            start(true);
            try {
              await edit();
            } finally {
              start(false);
            }
          }}
        >
          {entry.key === "anime" || entry.key === "krea"
            ? "在新画布编辑"
            : "打开增强"}
        </button>
      </div>
    </dialog>
  );
}
function App() {
  const projects = useRef<ProjectControls>(null);
  const [preview, view] = useState<Entry | null>(null);
  const [page, go] = useState<Page>("create"),
    [dialog, show] = useState<Dialog>(null),
    [st, sync] = useState<Status | null>(null);
  const [modeOverride, setModeOverride] = useState<boolean | null>(null);
  const [switching, setSwitching] = useState(false);
  const board = modeOverride ?? st?.pro ?? false;
  const professional = board;
  const [trialInfo,trackTrial]=useState<{id:string,base:string,rows:number[][]}|null>(null);
  const [rank,setRank]=useState<{base:string,rows:number[][],scores:number[],best:number,files:string[]}|null>(null);
  const [judging,judge]=useState(false);
  const [flow, setFlow] = useState<FlowDraft | null>(null);
  const [pair, setPair] = useState<Pair | null>(null);
  const [book, openBook] = useState(false);
  const [previousRecipe, remember] = useState<{
    recipe: Recipe;
    tunes: Record<string, Tuning>;
    draftNoise: number | null;
    denoise: number;
    tileNoise: number;
    image: Pic | null;
    extras: Pic[];
    mask: MaskDraft | null;
    art: Pic | null;
    after: string;
  } | null>(null);
  const [copies, setCopies] = useState(1);
  const [tunes, setTunes] = useState<Record<string, Tuning>>({});
  const [detailSeed, setDetailSeed] = useState<number | undefined>();
  async function changeMode(pro: boolean) {
    if (switching) return;
    setSwitching(true);
    try {
      const response = await call("mode", { pro });
      setModeOverride(response.pro);
    } catch (e) {
      err(e);
    } finally {
      setSwitching(false);
    }
  }
  const [input, setInput] = useState<Pic>(example),
    [result, setResult] = useState<Pic | null>(exampleResult),
    [art, setArt] = useState<Pic | null>(null);
  const [scaleText, setScaleText] = useState("2");
  const factor = Number(scaleText);
  const scale = (value: number) => setScaleText(String(value));
  const [mode, choose] = useState<"fast" | "detail">("fast"),
    [model, setModel] = useState<"anime" | "krea">("krea"),
    [prompt, text] = useState(""),
    [shape, resize] = useState([768, 768]);
  const [sizeOpen, showSize] = useState(false);
  const [edit, retouch] = useState<Pic | null>(null);
  const [mask, setMask] = useState<MaskDraft | null>(null);
  const [draftNoise, setDraftNoise] = useState<number | null>(null);
  const [tileMode, setTileMode] = useState(false);
  const [tileNoise, setTileNoise] = useState(0.22);
  const [areas, setAreas] = useState<Area[]>([]);
  const [guide, changeGuide] = useState<Guide>({}),
    [allowAdapter, permit] = useState(false);
  const [extraPhotos, setExtraPhotos] = useState<Pic[]>([]);
  const addPhotos = useRef<HTMLInputElement>(null);
  const replacePhoto = useRef<HTMLInputElement>(null);
  const replaceAt = useRef(-1);
  const dragPhoto = useRef<number | null>(null);
  function reorder(from: number, to: number) {
    if (!imageRef || editLocked || from === to || from < 0 || to < 0 ||
        from > extraPhotos.length || to > extraPhotos.length) return;
    const ordered = [imageRef, ...extraPhotos];
    ordered.splice(to, 0, ...ordered.splice(from, 1));
    setRef(ordered[0], ordered.slice(1));
    setArt(null);
  }
  function setRef(p: Pic | null, extras: Pic[] = []) {
    setExtraPhotos(extras);
    permit(false);
    if (!p) changeGuide((g) => model === "krea" ? {variant: g.variant} : { checkpoint: g.checkpoint });
    setTileMode(false);
    setDraftNoise(null);
    setReference(p);
    setMask(null);
    retouch(null);
  }
  const [imageRef, setReference] = useState<Pic | null>(null),
    [layers, setLayers] = useState<Layer[]>([]),
    [seed, seedSet] = useState<number | undefined>();
  const [job, setJob] = useState<Job>({ state: "idle", label: "" }),
    [warn, alert] = useState(""),
    [drag, highlight] = useState(false),
    [testing, optIn] = useState(false),
    [withModel, bundle] = useState(false);
  const previous = useRef<string[]>([]);
  const [dark, theme] = useState(false),
    [stars, starOnly] = useState(false),
    [query, search] = useState("");
  const [negative, neg] = useState("low quality, blurry, watermark, text"),
    [denoise, noise] = useState(0.55);
  function prepareRefine(pic: Pic) {
    if (imageRef || model !== "anime" || pic.w !== 512 || pic.h !== 512) return;
    setRef(pic);
    setDraftNoise(denoise);
    setArt(null);
    resize([768, 768]);
    noise(0.25);
    msg("已将试画作为参考图，确认后再精修");
  }
  function returnToDraft() {
    if (!imageRef || draftNoise === null) return;
    setArt(imageRef);
    setRef(null);
    resize([512, 512]);
    noise(draftNoise);
  }
  const [series, batch] = useState<Pic[]>([]),
    [outputs, results] = useState<string[]>([]),
    [group, setGroup] = useState(""),
    [preparing, prepare] = useState(false);
  const [look, select] = useState(-1),
    [light, lighting] = useState(false),
    [panel, popup] = useState<"looks" | "reader" | "words" | null>(null);
  const [pendingWords, stageWords] = useState<string | null>(null);
  const [readerStart, setReaderStart] = useState<string>();
  function toLooks(txt: string) {
    stageWords(txt);
  }
  function dismissPanel() {
    if (pendingWords !== null) stageWords(null);
    else popup(null);
  }
  function readCurrent() {
    setReaderStart(input.src);
    popup("reader");
    refresh();
  }
  function asReference(p: Pic) {
    setRef(p);
    setArt(null);
    if (model === "krea") {
      if (!guide.styleRef && !imageRef && shape.join() === "768,768") resize(referenceSize(p.w,p.h));
      return;
    }
    if (imageRef || shape.join() !== "768,768") return;
    resize(
      p.w / p.h > 1.18
        ? [1024, 768]
        : p.w / p.h < 0.85
          ? [768, 1024]
          : [768, 768],
    );
  }
  function fromEnhance() {
    asReference(input);
    go("create");
    show(null);
  }
  const [undo, backup] = useState<{
    prompt: string;
    look: number;
    light: boolean;
    layers?: Layer[];
  } | null>(null);
  const pics = series.length > 1 ? series : [input],
    many = pics.length > 1;
  const active = useRef(input.src),
    req = useRef(0);
  active.current = input.src;
  const combined = compose(prompt, look, light, model === "krea");
  const [trash, setTrash] = useState(false);
  const [undoDelete, setUndoDelete] = useState("");
  const [cursors, setPages] = useState<number[]>([]);
  const [shelf, setShelf] = useState<{items: Entry[]; before: number | null} | null>(null);
  const [reading, setReading] = useState(false);
  const before = cursors[cursors.length - 1];
  const visible = shelf?.items ?? (trash || stars || query || before ? [] : st?.gallery ?? []);
  function firstPage() {
    setPages([]);
    setShelf(null);
  }
  useEffect(() => {
    if (page !== "gallery" || !st) return;
    let current = true;
    setReading(true);
    const timer = window.setTimeout(async () => {
      try {
        const slice = await call("gallery", { query, stars, before, trash });
        if (!current) return;
        if (!slice.items.length && before) {
          setPages(old => old.slice(0,-1));
          return;
        }
        setShelf(slice);
      } catch (e) {
        if (current) err(e);
      } finally {
        if (current) setReading(false);
      }
    }, query ? 160 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [page, st?.gallery, query, stars, before, trash]);
  async function recover(token: string) {
    if (removing.current) return;
    removing.current = true;
    try {
      await call("restore-art", {token});
      if (token === undoDelete) setUndoDelete("");
      firstPage();
      await refreshActivity();
      msg("作品已恢复");
    } catch (e) {
      err(e);
    } finally {
      removing.current = false;
    }
  }
  function resetResults() {
    setResult(null);
    setGroup("");
    results([]);
    req.current++;
  }
  function resetGroup() {
    batch([]);
    resetResults();
  }
  function applyPrompt(
    subject: string,
    id = look,
    only = light,
    next?: Layer[],
  ) {
    if (compose(subject, id, only, model === "krea").length > 2400)
      return msg("合并后超过 2400 字，请先删减内容");
    backup({ prompt, look, light, layers: next ? layers : undefined });
    if (next) {
      setLayers(next);
      msg("已填入描述、画风和 LoRA 设置，可撤销");
    }
    stageWords(null);
    text(subject);
    go("create");
    select(id);
    lighting(only);
    popup(null);
  }
  async function switchPic(p: Pic, index: number) {
    const epoch = ++req.current;
    setInput(p);
    setResult(null);
    if (outputs[index])
      try {
        const pic = await output(outputs[index]);
        if (epoch === req.current) setResult(pic);
        else URL.revokeObjectURL(pic.src);
      } catch (e) {
        err(e);
      }
  }
  const removing = useRef(false);
  async function removeArt(h: Entry) {
    if (removing.current || !window.confirm(
      tr("删除这张作品？") + "\n" + h.file + "\n" +
      tr("移到回收站后可恢复图片、参数和收藏。已导出的副本不受影响。")
    )) return;
    removing.current = true;
    try {
      const {token} = await call("remove-art", { file: h.file, version: h.previewVersion });
      setUndoDelete(token);
      setShelf(old => old && {...old, items: old.items.filter(x => x.file !== h.file)});
      updateId.current++;
      previewCache.remove(h.file + "@" + h.previewVersion);
      view(null);
      sync(old => old && { ...old, gallery: old.gallery.filter(x => x.file !== h.file) });
      results(old => old.map(name => name === h.file ? "" : name));
      if (result?.local === h.file) setResult(null);
      if (art?.local === h.file) setArt(null);
      for (const d of sessions.current.values()) {
        if (d.art?.local === h.file) { d.art = null; d.slot.art = null; }
      }
      remember(null);
      msg("已移到回收站");
      await refreshActivity();
    } catch (e) {
      window.alert(e instanceof Error ? tr(e.message) : tr("删除失败"));
    } finally {
      removing.current = false;
    }
  }
  async function favorite(h: Entry) {
    try {
      const b = await call("star", { file: h.file });
      setShelf(old => old && {...old, items: old.items.map(x => x.file===h.file ? {...x, star:b.star} : x)});
      sync((prev) =>
        prev
          ? {
              ...prev,
              gallery: prev.gallery.map((x) =>
                x.file === h.file ? { ...x, star: b.star } : x,
              ),
            }
          : prev,
      );
    } catch (e) {
      err(e);
    }
  }
  const file = useRef<HTMLInputElement>(null),
    jobId = useRef(""),
    toast = useRef(0),
    resultName = useRef(""),
    [closed, end] = useState(false);
  const busy = job.state === "busy" || preparing,
    create = page === "create",
    key = create ? model : mode;
  const info = job.queue ?? { paused: false, waiting: [], history: [] };
  const editLocked =
    preparing || (job.state === "busy" && job.action !== "run");
  const queued = info.waiting.length;
  const background = busy || !!queued;
  useEffect(() => {
    desktop?.postMessage(background ? "busy" : "idle");
  }, [background]);
  const revision = useRef(0),
    expected = useRef("");
  async function queueControl(op: string, id?: string) {
    try {
      if (op === "release" && !window.confirm(tr("停止当前生成并暂停队列以释放显存？未完成的进度会丢失，排队任务保留。"))) return;
      const j = op === "release" ? await call("release-vram",{id}) : await call("queue", { op, id });
      revision.current++;
      setJob(j);
      jobId.current = j.state === "busy" ? j.id : "";
      if (op === "retry") msg("已加入重试队列");
    } catch (e) {
      err(e);
      void poll();
    }
  }
  const canTile =
    model === "anime" &&
    !mask &&
    !extraPhotos.length && imageRef?.w === 512 &&
    imageRef.h === 512 &&
    shape[0] === shape[1] &&
    (shape[0] === 768 || shape[0] === 1024);
  const refine = create && canTile && tileMode;
  const variant = guide.variant ?? "krea";
  const styleRef = model === "krea" && !!imageRef && !!guide.styleRef && !mask;
  const ipRef = model === "anime" && !!imageRef && !!guide.adapter && !!guide.vision && !mask && !refine;
  const groupRef = styleRef || (ipRef && extraPhotos.length > 0);
  const adapter = guide.adapter ?? (st?.resources?.adapter.length === 1 ? st.resources.adapter[0] : undefined);
  const vision = guide.vision ?? (st?.resources?.vision.length === 1 ? st.resources.vision[0] : undefined);
  const activeGuide: Guide | undefined =
    model !== "anime"
      ? styleRef ? {variant, styleRef:true, weight:guide.weight ?? 1} :
        variant !== "krea" ? {variant} : undefined
      : imageRef && !(canTile && tileMode) && (guide.control || guide.adapter)
        ? { ...guide, guideOnly: !!guide.guideOnly && !mask }
        : guide.checkpoint
          ? { checkpoint: guide.checkpoint }
          : undefined;
  const selectedGuide = create ? activeGuide : undefined;
  const modelName =
    model === "krea"
      ? "krea"
      : guide.checkpoint
        ? "local:" + guide.checkpoint
        : "anime";
  function projectSlot(): Slot {
    return {
      recipe: {
        ...currentRecipe(),
        guide: activeGuide,
        refine: !!(canTile && tileMode),
        denoise: canTile && tileMode ? tileNoise : denoise,
        tuning:
          tunes[canTile && tileMode ? "tiles" : profile(model, shape)] || {},
      },
      photo: imageRef,
      extraPhotos: styleRef || ipRef ? extraPhotos : [],
      mask,
      art,
    };
  }
  function capture() {
    return {
      slot: projectSlot(),
      shape,
      seed,
      layers,
      tunes,
      imageRef,
      extraPhotos,
      mask,
      art,
      denoise,
      tileNoise,
      tileMode,
      draftNoise,
      guide,
      areas,
      negative,
    };
  }
  const sessions = useRef(new Map<string, ReturnType<typeof capture>>());
  function switchModel(next: string) {
    if (modelName === next) return;
    sessions.current.set(modelName, capture());
    const d = sessions.current.get(next);
    sessions.current.delete(next);

    const isKrea = next === "krea";
    setModel(isKrea ? "krea" : "anime");
    setRef(d?.imageRef || null, d?.extraPhotos);
    setMask(d?.mask || null);
    setArt(d?.art || null);
    changeGuide(
      d?.guide ||
        (next.startsWith("local:") ? { checkpoint: next.slice(6) } : {}),
    );
    resize(d?.shape || shape);
    setAreas(d?.areas || []);
    seedSet(d?.seed);
    setTunes((prev) => ({
      ...prev,
      anime: d?.tunes.anime || {},
      draft: d?.tunes.draft || {},
      tiles: d?.tunes.tiles || {},
      krea: d?.tunes.krea || {},
    }));
    setLayers(d?.layers || []);
    noise(d?.denoise ?? 0.55);
    neg(d?.negative ?? "low quality, blurry, watermark, text");
    setTileMode(d?.tileMode || false);
    setTileNoise(d?.tileNoise ?? 0.22);
    setDraftNoise(d?.draftNoise ?? null);

    backup(null);
    remember(null);
    expected.current = "";
  }
  const currentNoise = refine ? tileNoise : denoise;
  const slot = refine ? "tiles" : profile(key, shape);
  const tuning = key === "fast" && factor === 4 ? {} : tunes[slot] || {};
  const customized =
    Object.keys(tuning).length > 0 ||
    (key === "detail" && detailSeed !== undefined);
  const runSeed = create ? seed : key === "detail" ? detailSeed : undefined;
  // The polling callback can outlive the submitted canvas, including during PNG decoding.
  const canvas = projectSlot();
  const canvasKey = JSON.stringify([
    fingerprint(canvas.recipe), imageRef?.src, canvas.extraPhotos.map(p => p.src), selectionId(mask),
  ]);
  const liveCanvas = useRef(canvasKey), submittedCanvas = useRef("");
  liveCanvas.current = canvasKey;
  function currentRecipe(): Recipe {
    return {
      key: model,
      guide: activeGuide,
      areas: model === "anime" && !(canTile && tileMode) ? areas : undefined,
      draft: prompt,
      style: look,
      lighting: light,
      negative,
      layers,
      shape,
      seed,
      denoise: currentNoise,
      refine,
      tuning,
    };
  }
  function fingerprint(r: Recipe) {
    return JSON.stringify([
      r.key,
      r.guide,
      r.areas || [],
      r.draft,
      r.style,
      r.lighting,
      r.negative,
      r.layers,
      r.shape,
      r.seed,
      r.denoise,
      r.refine,
      r.tuning,
    ]);
  }
  function setRecipe(r: Recipe, opening = false) {
    const target = r.guide?.checkpoint ? "local:" + r.guide.checkpoint : r.key;
    if (!opening && target !== modelName) {
      sessions.current.set(modelName, capture());
      sessions.current.delete(target);
    }
    setAreas(r.areas || []);
    setModel(r.key);
    changeGuide(r.guide || {});
    permit(false);

    text(r.draft);
    select(r.style);
    lighting(r.lighting);
    neg(r.negative);
    setLayers(r.layers);
    resize(r.shape);
    seedSet(r.seed);
    setTileMode(r.refine);
    backup(null);
  }
  function applyRecipe(r: Recipe) {
    if (busy) return;
    const destination = r.guide?.checkpoint
      ? "local:" + r.guide.checkpoint
      : r.key;
    const prior = sessions.current.get(destination);
    if (
      destination !== modelName &&
      (prior?.imageRef || prior?.art) &&
      !window.confirm(tr("套用配方会替换目标模型的参考图和选区，继续吗？"))
    )
      return;
    if (!r.guide?.styleRef && !r.guide?.adapter && extraPhotos.length && r.key === model &&
        !window.confirm(tr("图生图只保留第一张，继续吗？"))) return;
    remember({
      extras: extraPhotos,
      recipe: currentRecipe(),
      tunes,
      draftNoise,
      denoise,
      tileNoise,
      image: imageRef,
      mask,
      art,
      after: fingerprint(r),
    });
    if ((!r.guide?.styleRef && !r.guide?.adapter) || r.key !== model) setExtraPhotos([]);
    setRecipe(r);
    (r.refine ? setTileNoise : noise)(r.denoise);
    const target = r.refine ? "tiles" : profile(r.key, r.shape);
    setTunes((old) => ({ ...old, [target]: r.tuning }));
    if (!r.refine && (r.shape[0] !== r.shape[1] || r.shape[0] === 512))
      setDraftNoise(null);
    openBook(false);
    msg("配方已填入，确认后再生成");
  }
  const canUndoRecipe =
    create &&
    previousRecipe &&
    previousRecipe.image === imageRef &&
    previousRecipe.mask === mask &&
    previousRecipe.art === art &&
    previousRecipe.after === fingerprint(currentRecipe());
  function undoRecipe() {
    if (!previousRecipe || !canUndoRecipe) return;
    setRecipe(previousRecipe.recipe);
    setExtraPhotos(previousRecipe.extras);
    setDraftNoise(previousRecipe.draftNoise);
    setTunes(previousRecipe.tunes);
    noise(previousRecipe.denoise);
    setTileNoise(previousRecipe.tileNoise);
    remember(null);
    msg("已撤销配方");
  }
  useEffect(() => {
    if (previousRecipe && create && !canUndoRecipe) remember(null);
  }, [previousRecipe, create, canUndoRecipe]);
  function applyFlow(t: Tuning, pin?: number) {
    setTunes((prev) => ({ ...prev, [slot]: t }));
    if (create) seedSet(pin);
    else if (key === "detail") setDetailSeed(pin);
    setFlow(null);
  }
  async function openFlow() {
    if (!st || busy || flow) return;
    const source = create ? imageRef : input;
    const images: Blob[] = [];
    const masked = create && !!mask;
    let alpha = false;
    try {
      prepare(true);
      if (source) {
        const img = await asPNG(source, create, masked ? shape : undefined);
        const code = new Uint8Array(await img.slice(25, 26).arrayBuffer())[0];
        alpha = code === 4 || code === 6;
        images.push(img);
        if (create && groupRef)
          for (const pic of extraPhotos) images.push(await asPNG(pic, true));
        if (masked && mask) images.push(mask.blob);
      }
      setFlow({
        areas: create && model === "anime" && !refine ? areas : undefined,
        guide: selectedGuide,
        key,
        title: selectedGuide?.checkpoint || st.packs[packKey].title,
        compact: st.compact,
        shape,
        scale: factor,
        prompt: create ? combined : "",
        negative,
        denoise: currentNoise,
        refine,
        layers: create ? layers : [],
        seed: runSeed,
        tuning,
        masked,
        styleCount: create && groupRef ? extraPhotos.length + 1 : undefined,
        inputSize: source ? (masked ? shape : [source.w, source.h]) : undefined,
        alpha,
        images,
        batch: !create && many,
      });
    } catch (e) {
      err(e);
    } finally {
      prepare(false);
    }
  }
  const packKey = key === "krea" ? variant : key;
  const requiredPack = key === "krea" && styleRef && st?.packs[variant].ready ? "kreaStyle" : packKey;
  const hw = st?.hardware,
    ready = st?.runtime && (!!selectedGuide?.checkpoint || st.packs[requiredPack].ready);
  const missing = !create || !st ? [] : [
    !st.runtime && "本地引擎",
    !guide.checkpoint && !st.packs[packKey].ready && st.packs[packKey].title,
    styleRef && !st.packs.kreaStyle.ready && "Krea Style LoRA",
    ...(["checkpoint","control","vision","adapter"] as const).map(k=>{
      const file = selectedGuide?.[k];
      return file && !st.resources[k].includes(file) && file;
    }),
    selectedGuide?.adapter && !selectedGuide.vision && "CLIP Vision",
    selectedGuide?.adapter && !st.resources.plugin && "ComfyUI_IPAdapter_plus",
    ...layers.filter(l=>!st.loras.includes(l.file)).map(l=>l.file),
  ].filter(Boolean);
  const peak = create && !guide.checkpoint && st?.runs.find(r =>
    r.state==="success" && r.variant===packKey && r.shape?.join()===shape.join() &&
    r.refs===(imageRef ? 1+extraPhotos.length : 0) && r.control===!!selectedGuide?.control &&
    r.adapter===!!selectedGuide?.adapter && r.styleRef===styleRef &&
    r.mode===(refine ? "tiles" : mask ? "mask" : imageRef ? "image" : "text") && r.gpuSamples>0);
  const optional =
    dialog === "runtime" &&
    st &&
    !st.runtime &&
    (page === "enhance" || create) &&
    key !== "krea" &&
    !selectedGuide?.checkpoint &&
    !st.packs[key].ready
      ? st.packs[key]
      : null;
  const target =
    st && dialog && dialog in st.packs ? st.packs[dialog as Key] : null;
  const sample = result === exampleResult;
  const current = create ? art : result;
  const title = create ? "创作" : "增强";
  const failed = job.state === "error";
  function msg(s: string) {
    clearTimeout(toast.current);
    alert(s);
    toast.current = window.setTimeout(() => alert(""), 4600);
  }
  function err(e: unknown) {
    msg(e instanceof Error ? e.message : "连接异常");
  }
  const initialHardware = useRef(true);
  const updateId = useRef(0);
  async function refreshActivity() {
    const id = ++updateId.current;
    try {
      const a = await call("activity");
      if (id === updateId.current)
        sync((old) =>
          old
            ? {
                ...old,
                gallery: a.gallery,
                runs: a.runs,
                hardware: { ...old.hardware, disk: a.disk },
              }
            : old,
        );
    } catch (e) {
      err(e);
    }
  }
  async function refreshModels() {
    const before = st?.resources?.checkpoint || [];
    const data = await refresh();
    if (!data) return;
    const after: string[] = data.resources?.checkpoint || [];
    const added = after.filter((n) => !before.includes(n));
    msg(
      added.length === 1
        ? "已添加 · " + added[0]
        : "已刷新 · 本地 SDXL " + after.length + " 个",
    );
  }
  async function refresh() {
    try {
      const id = ++updateId.current;
      const data = await call("state");
      if (id !== updateId.current && st) return;
      if (initialHardware.current) {
        initialHardware.current = false;
        if (
          model === "anime" &&
          data.compact &&
          !data.pro &&
          !data.gallery.length &&
          document.querySelector(".frame")
        )
          resize((old) => (old.join("x") === "768x768" ? [512, 512] : old));
      }
      language(data.language);
      sync(data);
      theme(data.dark);
      return data;
    } catch (e) {
      err(e);
    }
  }
  async function folder(folder: string) {
    try {
      await call("folder", { folder });
      if (folder === "checkpoints")
        msg("放入可信的 SDXL .safetensors 底模，然后点刷新");
    } catch {
      msg(
        folder === "checkpoints"
          ? "将 SDXL .safetensors 放进 data/models/checkpoints，返回后点刷新"
          : "文件夹位于 data/" + (folder === "loras" ? "models/loras" : folder),
      );
    }
  }
  const polling = useRef(false);
  async function poll() {
    if (polling.current) return;
    polling.current = true;
    try {
      const before = revision.current;
      const j: Job = await call("job");
      if (before !== revision.current) return;
      if (
        j.queue?.history[0]?.id !== job.queue?.history[0]?.id &&
        j.state === "busy"
      )
        void refreshActivity();
      if (j.state === "busy") {
        jobId.current = j.id!;
        setJob(j);
        return;
      }
      if (!j.id || !jobId.current) {
        setJob((old) =>
          JSON.stringify(old.queue) === JSON.stringify(j.queue)
            ? old
            : { ...old, queue: j.queue },
        );
        return;
      }
      jobId.current = "";
      if (j.action === "run") await refreshActivity();
      else await refresh();
      if (before !== revision.current) return;
      if ((j.file || j.files?.length) && j.id === expected.current) {
        const pic = await output(j.file || j.files![0]);
        if (before !== revision.current) {
          URL.revokeObjectURL(pic.src);
          return;
        }
        if (j.key === "fast" || j.key === "detail") {
          if (resultName.current === active.current) {
            setResult(pic);
            results(j.files || []);
            setGroup(j.id!);
          } else URL.revokeObjectURL(pic.src);
        } else if (j.id === expected.current && liveCanvas.current === submittedCanvas.current) {
          setArt(pic);
        } else {
          URL.revokeObjectURL(pic.src);
          setJob(j);
          msg("上一张已保存到作品，当前画布未改变");
          return;
        }
      }
      setJob(j);
      if (j.state !== "error") msg(j.label);
    } catch (e) {
      if (jobId.current) {
        jobId.current = "";
        setJob({
          state: "error",
          label: "本地连接中断，请重启 ImageFusion Studio",
        });
      } else if (busy)
        setJob({ state: "error", label: "结果读取失败，请从作品页重新打开" });
    } finally {
      polling.current = false;
    }
  }
  useEffect(() => {
    refresh();
    poll();
  }, []);
  useEffect(() => {
    if ((busy || dialog === "queue" || queued > 0) && !preparing) {
      let id = 0;
      const reset = () => {
        window.clearInterval(id);
        id = window.setInterval(
          poll,
          document.hidden ? 3500 : busy ? 750 : 2200,
        );
      };
      const wake = () => {
        reset();
        if (!document.hidden) void poll();
      };
      reset();
      document.addEventListener("visibilitychange", wake);
      return () => {
        window.clearInterval(id);
        document.removeEventListener("visibilitychange", wake);
      };
    }
  }, [busy, preparing, input.src, dialog, queued]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        show(null);
        dismissPanel();
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [pendingWords]);
  async function start(data: Record<string, unknown>) {
    if (data.action === "run" ? editLocked : busy) return;
    try {
      const j = await call("start", data);
      revision.current++;
      expected.current = j.accepted;
      submittedCanvas.current = canvasKey;
      if (j.accepted !== j.id)
        msg("已加入队列 · 等待 " + j.queue.waiting.length + " 项");
      jobId.current = j.state === "busy" ? j.id : "";
      setJob(j);
      show(null);
      return true;
    } catch (e) {
      err(e);
    }
  }
  async function run(){return renderJob()}
  async function renderJob(trials?:number[][]) {
    if (limit||trialInfo) return;
    if (!st) return show("offline");
    if (!st.runtime) {
      refresh();
      bundle(
        !selectedGuide?.checkpoint && key !== "krea" && !st.packs[key].ready,
      );
      return show("runtime");
    }
    if (!selectedGuide?.checkpoint && !st.packs[requiredPack].ready) return setup(requiredPack);
    if (
      selectedGuide?.adapter &&
      (!selectedGuide.vision || !allowAdapter || !st.resources.plugin)
    )
      return msg("请在高级选项中检查 IP-Adapter 插件与视觉编码器，并确认信任");
    if (missing.length) return msg(tr("缺少组件 ·") + " " + missing.join("、"));
    if (create && !prompt.trim()) return msg("先写一段画面描述");
    if (create && combined.length > 2400)
      return msg("合并后超过 2400 字，请删减描述");
    if (!create) {
      resultName.current = pics[0].src;
      setInput(pics[0]);
      resetResults();
    }
    const ids: string[] = [];
    let maskId: string | undefined;
    let sent = false;
    try {
      prepare(true);
      if (!create) {
        for (const p of pics) ids.push(await stage(p));
      } else if (imageRef) {
        ids.push(await stage(imageRef, true, mask ? shape : undefined));
        if (groupRef)
          for (const pic of extraPhotos) ids.push(await stage(pic, true));
        if (mask) maskId = await stageBlob(mask.blob);
      }
      sent = !!(await start({
        action: "run",
        areas: create && model === "anime" && !refine ? areas : undefined,
        guide: selectedGuide,
        allowAdapter: !!selectedGuide?.adapter && allowAdapter,
        key,
        scale: factor,
        shape,
        prompt: create ? combined : "",
        draft: create ? prompt : "",
        style: create ? look : -1,
        lighting: light,
        negative: create ? negative : "",
        denoise: currentNoise,
        refine,
        origin: create ? imageRef?.local : !many ? input.local : undefined,
        layers: create ? layers : [],
        seed: trials ? runSeed ?? crypto.getRandomValues(new Uint32Array(1))[0] : runSeed,
        tuning,
        experimental: testing,
        copies: trials?.length ?? (key === "krea" ? copies : undefined),
        trials,
        staged: ids,
        mask: maskId,
        strokes: maskId ? mask?.strokes : undefined,
      }));
      if(sent && trials){setRank(null);trackTrial({id:expected.current,base:JSON.stringify([modelName,layers]),rows:trials})}
      if (sent && selectedGuide?.adapter) permit(false);
    } catch (e) {
      err(e);
    } finally {
      if (!sent && ids.length)
        await call("unstage", { ids: maskId ? [...ids, maskId] : ids }).catch(
          () => {},
        );
      prepare(false);
    }
  }
  async function load(files?: FileList | null, append = false, replace = -1) {
    if (!files?.length || editLocked) return;
    const all = Array.from(files);
    const multi = create && (model === "krea" || !!(adapter && vision));
    if (create && !multi && all.length > 1)
      return msg("请先导入一张图，在高级选项的参考控制里选择 IP-Adapter 和 CLIP Vision。");
    const keep = multi && append && imageRef ? [imageRef, ...extraPhotos] : [];
    if (multi && all.length + keep.length > 6)
      return msg("最多 6 张参考图，请先移除多余图片");
    if (all.length > (create ? (multi ? 6 : 1) : 12))
      return msg(create ? "参考图一次只选一张" : "每批最多 12 张");
    const list: Pic[] = [],
      urls: string[] = [];
    try {
      for (const f of all) {
        if (
          !["image/png", "image/jpeg", "image/webp"].includes(f.type) ||
          f.size > pngBytes
        )
          throw Error("请选择 136 MiB 以内的 PNG、JPG 或 WebP");
        const u = URL.createObjectURL(f);
        urls.push(u);
        const p = await picture(u, f.name);
        if (!fitsPlane(p.w, p.h)) throw Error(f.name + " · " + inputHint);
        list.push(p);
      }
      if (create) {
        if (mask && !window.confirm(tr("替换参考图会清除当前选区，继续吗？"))) {
          urls.forEach((u) => URL.revokeObjectURL(u));
          return;
        }
        if (replace >= 0 && imageRef) {
          const group = [imageRef, ...extraPhotos];
          if (replace >= group.length || list.length !== 1) throw Error("请重新选择参考图");
          group[replace] = list[0];
          setRef(group[0], group.slice(1));
          setArt(null);
          return;
        }
        const chosen = [...keep, ...list];
        if (multi && chosen.length > 1) {
          setRef(chosen[0], chosen.slice(1));
          if (model === "krea") changeGuide({variant, styleRef:true, weight:guide.weight ?? 1});
          else changeGuide({...guide,adapter,vision,guideOnly:guide.guideOnly ?? true,
                            combine:guide.combine ?? "average"});
          setArt(null);
        } else asReference(list[0]);
      } else {
        resetResults();
        batch(list.length > 1 ? list : []);
        setInput(list[0]);
      }
    } catch (e) {
      urls.forEach((u) => URL.revokeObjectURL(u));
      err(e);
    }
  }
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (
        !pair &&
        !preview &&
        !document.querySelector("dialog[open]") &&
        !panel &&
        !edit &&
        !book &&
        !flow &&
        !dialog &&
        (create || page === "enhance") &&
        e.clipboardData?.files.length
      ) {
        e.preventDefault();
        load(e.clipboardData.files, styleRef || ipRef);
      }
    };
    const shortcuts = (e: KeyboardEvent) => {
      if (
        (!e.ctrlKey && !e.metaKey) ||
        preview ||
        document.querySelector("dialog[open]") ||
        e.altKey ||
        e.shiftKey ||
        e.isComposing ||
        e.repeat ||
        closed ||
        pair ||
        panel ||
        edit ||
        book ||
        flow ||
        dialog ||
        (!create && page !== "enhance")
      )
        return;
      if (e.code === "KeyO") {
        e.preventDefault();
        pick();
      } else if (e.code === "KeyS") {
        e.preventDefault();
        if (create) projects.current?.save();
        else if (current || input.local) save(current || input);
        else msg("暂时没有可导出的图片");
      } else if (e.code === "KeyE") {
        e.preventDefault();
        if (current || (!create && input.local)) save(current || input);
        else msg("暂时没有可导出的图片");
      }
    };
    window.addEventListener("keydown", shortcuts);
    window.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", shortcuts);
      window.removeEventListener("paste", paste);
    };
  });
  useEffect(() => {
    const used = [
      input.src,
      result?.src,
      art?.src,
      imageRef?.src,
      ...extraPhotos.map(x => x.src),
      ...(previousRecipe?.extras || []).map(x => x.src),
      ...series.map((x) => x.src),
      ...Array.from(sessions.current.values()).flatMap((d) => [
        d.imageRef?.src,
        ...d.extraPhotos.map(x => x.src),
        d.art?.src,
      ]),
    ].filter((x): x is string => !!x && x.startsWith("blob:"));
    for (const src of previous.current)
      if (!used.includes(src)) URL.revokeObjectURL(src);
    previous.current = used;
  }, [input, result, art, imageRef, extraPhotos, previousRecipe, series, modelName]);
  function pick() {
    if (!editLocked) file.current?.click();
  }
  function setup(k: Key | "runtime") {
    if (!st) return show("offline");
    refresh();
    show(k);
  }
  function installStatus(k: Key | "runtime", ready: boolean, label: string) {
    const plan = st?.plans[k];
    if (plan?.problem) return "查看问题";
    if (ready) return k === "runtime" ? "已安装" : "已就绪";
    if (plan?.resume) return plan.download ? "继续下载" : "继续校验";
    return label;
  }
  function installSize(k: Key | "runtime", total: string) {
    const plan = st?.plans[k];
    if (!plan?.resume || plan.problem) return total;
    return plan.download ? "还需 " + fmt(plan.download) : "下载完成";
  }
  function save(pic: Pic) {
    const a = document.createElement("a");
    a.download = pic.name;
    a.href = pic.src;
    a.click();
  }
  function adjust(k: "fast" | "detail") {
    if (mode === k) return;
    choose(k);
    resetResults();
  }
  async function restore(h: Entry) {
    if (busy) return;
    try {
      const pic = await output(h.file);
      if (h.key === "anime" || h.key === "krea") {
        let original: Pic | null = null;
        let selection: MaskDraft | null = null;
        const references: Pic[] = [];
        const saved = await call("art-inputs", {file:h.file});
        if (saved.images?.length) {
          try {
            for (const hash of saved.images) references.push(await projectImage(hash));
            if (h.masked) selection = await restoreMask(saved.strokes, h.shape!);
            original = references[0];
            if (h.origin) original.local = h.origin;
          } catch {
            references.splice(0).forEach(p => URL.revokeObjectURL(p.src));
            msg("参考图缺失，请重新导入");
          }
        }
        if (
          !original && h.inputSize &&
          h.origin &&
          /^Mica_(?:\d+_|mix_[0-9a-f]{16})\.png$/.test(h.origin)
        ) {
          original = await output(h.origin).catch(() => null);
          if (
            original &&
            h.refine &&
            (original.w !== 512 || original.h !== 512)
          ) {
            URL.revokeObjectURL(original.src);
            original = null;
          }
        }
        if (!(await projects.current?.flush(true))) {
          URL.revokeObjectURL(pic.src);
          if (original) URL.revokeObjectURL(original.src);
          references.slice(1).forEach(p => URL.revokeObjectURL(p.src));
          return;
        }
        expected.current = "";
        setArt(pic);
        remember(null);
        setAreas(h.areas || []);
        setModel(h.key);
        text(h.draft ?? h.prompt ?? "");
        select(h.style ?? -1);
        lighting(!!h.lighting);
        backup(null);
        neg(h.negative ?? "low quality, blurry, watermark, text");
        noise(h.refine ? 0.25 : (h.denoise ?? 0.55));
        if (h.refine) {
          setTileNoise(h.denoise ?? 0.22);
          if (!original) msg("请重新导入 512×512 试画并勾选分块精修");
        } else if (h.masked && original && !selection)
          msg("已恢复参考图。重绘前请重新涂选区。");
        else if (h.styleCount && h.styleCount > 1 && references.length !== h.styleCount)
          msg("已恢复参数，请重新导入整组参考图。保存工程可保留全部参考图。");
        else if (h.inputSize && !original)
          msg(
            h.masked
              ? "已恢复参数，请重新导入参考图并涂选区"
              : "已恢复参数，请重新导入参考图",
          );
        resize(h.shape!);
        setLayers(
          h.layers ??
            (h.lora
              ? [{ role: "画风", file: h.lora, strength: h.strength ?? 0.65 }]
              : []),
        );
        const previousSlot = h.refine ? "tiles" : profile(h.key, h.shape!);
        setTunes((prev) => ({ ...prev, [previousSlot]: h.tuning || {} }));
        seedSet(h.seed);
        setRef(original, references.slice(1));
        setMask(selection);
        changeGuide(
          original ? h.guide || {} : h.key === "krea" ? {variant: h.guide?.variant} : { checkpoint: h.guide?.checkpoint },
        );

        sessions.current.clear();
        setTileMode(!!original && !!h.refine);
        go("create");
      } else {
        resetGroup();
        const original =
          h.origin && (h.key === "fast" || h.key === "detail")
            ? await output(h.origin).catch(() => null)
            : null;
        if (original && h.scale && (h.key === "fast" || h.key === "detail")) {
          choose(h.key);
          scale(h.scale);
          setInput(original);
          setResult(pic);
          setTunes((old) => ({ ...old, [h.key]: h.tuning || {} }));
          if (h.key === "detail") setDetailSeed(h.seed);
        } else {
          setInput(pic);
        }
        go("enhance");
      }
    } catch (e) {
      err(e);
    }
  }
  function openPick() {
    const base = create ? imageRef || art : input;
    if (!base || busy) return;
    const variant = (create ? (imageRef ? art : null) : result) || undefined;
    setPair({
      base,
      variant,
      creation: create,
      title: create ? "创作结果" : sample ? "超分 2×" : "增强结果",
    });
  }
  async function storeComposition(blob: Blob) {
    const r = await fetch("/composite", {
      method: "POST",
      headers: { "X-Mica": token },
      body: blob,
    });
    const j = await r.json();
    if (!r.ok) throw Error(j.error || "保存失败");
    await refresh();
  }
  const latest = st?.runs?.[0];
  const upload = (
    <input
      type="file"
      multiple={!create || model === "krea" || !!(adapter && vision)}
      hidden
      ref={file}
      accept="image/png,image/jpeg,image/webp"
      onChange={(e) => {
        load(e.target.files);
        e.target.value = "";
      }}
    />
  );
  const name = hw?.gpu
    .replace("NVIDIA GeForce ", "")
    .replace(" Laptop GPU", "");
  const referenceStrip = imageRef && (
    <>
    <div className="styleCount">
      <strong>{styleRef ? "画风参考图" : "IP-Adapter"}</strong>
      <span>{1+extraPhotos.length} / 6</span>
    </div>
    <small>拖动缩略图排序，点编号替换单张</small>
    <div className="stylePhotos">
      {[imageRef,...extraPhotos].map((pic,i) =>
        <div className="stylePhoto" key={pic.src} draggable={!editLocked}
          onDragStart={e=>{dragPhoto.current=i;e.dataTransfer.setData("text/plain",String(i+1));e.dataTransfer.effectAllowed="move";}}
          onDragEnd={()=>{dragPhoto.current=null;}}
          onDragOver={e=>{if(dragPhoto.current!==null)e.preventDefault();}}
          onDrop={e=>{
            e.preventDefault();
            if(dragPhoto.current!==null) reorder(dragPhoto.current,i);
            dragPhoto.current=null;
          }}>
          <img src={pic.src} alt={pic.name} draggable={false} title={pic.name} />
          <button className="changeOne" type="button" title="替换这张参考图"
            aria-label={tr("替换这张参考图")+" "+(i+1)}
            onClick={()=>{replaceAt.current=i;replacePhoto.current?.click();}}>{i+1} · 替换</button>
          {i>0 && <button className="moveOne" type="button" title="向前移动"
            aria-label={tr("向前移动")+" "+(i+1)} onClick={()=>reorder(i,i-1)}>←</button>}
          <button type="button" aria-label={tr(styleRef ? "移除画风参考图" : "移除人物参考图")+" "+(i+1)}
            onClick={()=>{
              const rest=[imageRef,...extraPhotos].filter((_,n)=>n!==i);
              setRef(rest[0] || null,rest.slice(1));
              setArt(null);
            }}><X/></button>
        </div>)}
      {extraPhotos.length < 5 && <button className="morePhotos"
        title={styleRef ? "添加画风参考图" : "添加人物参考图"} aria-label={styleRef ? "添加画风参考图" : "添加人物参考图"}
        onClick={()=>addPhotos.current?.click()}><ImagePlus/></button>}
    </div>
    </>
  );
  const sizes = kreaSizes;
  function setShape(next:number[]) {
    if (next.join() === shape.join()) return true;
    if (mask && !window.confirm(tr("更改尺寸会清除当前选区，继续吗？"))) return false;
    if (!["768×768", "1024×1024"].includes(next.join("×"))) {
      setDraftNoise(null);setTileMode(false);
    }
    if (mask) {setMask(null);msg("已更改画布大小，请重新涂选区");}
    setArt(null);resize(next);return true;
  }
  const plan = scalePlan(pics, mode, factor);
  const sizeInfo = plan.valid && factor <= 16384
    ? Math.round(input.w * factor) + " × " + Math.round(input.h * factor)
    : "—";
  function changeScale(value: string) {
    if (Number(value) !== factor) {
      resetResults();
      if (input === example && Number(value) === 2 && mode === "fast")
        setResult(exampleResult);
    }
    setScaleText(value);
  }
  const estimate =
    dialog && st && (dialog === "runtime" || dialog in st.packs)
      ? st.plans[dialog as Key | "runtime"]
      : null;
  const extraPlan = optional && withModel ? st?.plans[key] : null;
  const downloadBytes = (estimate?.download ?? 0) + (extraPlan?.download ?? 0);
  const diskNeeded = (estimate?.required ?? 0) + (extraPlan?.download ?? 0);
  const issue =
    estimate?.problem ||
    extraPlan?.problem ||
    (hw && diskNeeded > hw.disk ? "可用空间不足，请清理磁盘后重试。" : "");
  const oversized = !create && pics.some((p) => !fitsPlane(p.w, p.h));
  const limit = !create && (oversized || plan.blocked);
  const notice = preparing ? (
    <p className="progress">准备本地图片…</p>
  ) : busy ||
    failed ||
    (job.action === "install" && job.state === "cancelled") ? (
    <div className={"progress " + (failed ? "error" : "")}>
      <div>
        {busy && <LoaderCircle className="spin" />}
        <span>{job.label}</span>
        {busy ? (
          <button
            onClick={() =>
              call("cancel", { id: job.id })
                .then(() => msg("已请求取消，正在安全停止"))
                .catch(err)
            }
          >
            取消
          </button>
        ) : (
          <button
            onClick={() =>
              setJob({ state: "idle", label: "", queue: job.queue })
            }
          >
            <X />
          </button>
        )}
      </div>
      {!busy && job.action === "install" && job.key && (
        <button
          className="tiny"
          onClick={() => {
            setup(job.key!);
            bundle(!!job.withModel && job.withModel === key);
          }}
        >
          <RefreshCw />
          查看并继续
        </button>
      )}
      {busy && !!job.total && (
        <>
          <progress max={job.total} value={job.done} />
          <small>
            {job.total > 10000
              ? fmt(job.done || 0) + " / " + fmt(job.total)
              : job.done + " / " + job.total + (job.label.includes(" 块 ·") ? " 块" : " 步")}
          </small>
        </>
      )}
    </div>
  ) : null;
  useEffect(()=>{
    if(!trialInfo||job.state==="busy")return;
    if(job.id!==trialInfo.id){trackTrial(null);return}
    const files=job.files;
    trackTrial(null);
    if(!files||files.length!==trialInfo.rows.length)return;
    const worker=new Worker("/tag-worker.js");
    judge(true);
    const stop=()=>{worker.terminate();judge(false)};
    worker.onmessage=({data})=>{
      stop();
      if(data.error)return msg("美学评分失败，试画仍在作品页 · "+data.error);
      const scores:number[]=data.scores;
      const best=scores.indexOf(Math.max(...scores));
      setRank({best,scores,files,rows:trialInfo.rows,base:trialInfo.base});
    };
    worker.onerror=()=>{stop();msg("评分未完成，试画已保存")};
    worker.postMessage({token,trial:files});
  },[job,trialInfo]);
  const taskHeading = (
    <div className="taskHeading">
      <h1>{create ? "图像创作" : "画质增强"}</h1>
      {st ? (
        <button
          className={"flowLaunch" + (customized ? " changed" : "")}
          disabled={!st || busy || limit}
          onClick={openFlow}
          title={customized ? "查看和修改自定参数" : "查看节点或调整参数"}
        >
          <Workflow />
          工作流{customized && <span aria-label="有自定参数" />}
        </button>
      ) : customized ? (
        <button
          className="tiny"
          onClick={() => applyFlow({}, create ? seed : undefined)}
          title="保留画面，恢复默认工作流"
        >
          自定参数 · 还原
        </button>
      ) : null}
    </div>
  );
const labels:Record<Variant,string>={krea:"4 位 · 节省显存",kreaInt8:"8 位 · 旋转量化",kreaFP8:"8 位 · 缩放",kreaFP8Plain:"8 位 · 标准",kreaMX:"8 位 · 分块缩放",kreaBF16:"16 位 · 占用较高"};
const low=!!hw&&((hw.vfree<10*2**30)||(hw.ram>0&&hw.ram<24*2**30));
const recent=st?.runs.find(r=>r.state==="success"&&r.gpuSamples>0&&r.variant&&Object.hasOwnProperty.call(kreaModels,r.variant)&&r.vramPeak&&hw?.vram&&r.vramPeak<hw.vram*.94&&st?.packs[r.variant as Variant]?.ready);
const best:Variant|undefined=!hw?.gpu||!hw.vram?undefined:recent?recent.variant as Variant:
 low&&/RTX\s*(?:50\d\d|.*Blackwell)/i.test(hw.gpu)?"krea":low?"kreaInt8":"kreaFP8";
const pickVariant=(v:Variant)=>{if(model!=="krea") switchModel("krea");changeGuide(g=>({...g,variant:v}))};
const [adding,setAdding]=useState(false);
const addModel=<button className="tiny" onClick={()=>setAdding(true)}><FolderOpen/>添加模型</button>;
const modelSelect=(<><select
                      id="drawing-model"
                      title={guide.checkpoint || undefined}
                      aria-label="绘画模型"
                      value={model === "krea" ? variant : modelName}
                      onChange={(e) => {
                        const v=e.target.value;
                        if (Object.prototype.hasOwnProperty.call(kreaModels,v)) {
                          pickVariant(v as Variant);
                        } else switchModel(v);
                      }}
                      disabled={editLocked}
                    >
                      <optgroup label="Krea 2 Turbo">
                        {Object.entries(kreaModels).map(([k, label]) => <option key={k} value={k}>
                          {(best===k?"★ ":"")+"Krea 2 Turbo · "+label+" · "+labels[k as Variant]+(st?.packs[k as Variant].ready?" · 已装":"")}
                        </option>)}
                      </optgroup>
                      <option value="anime">Illustrious XL · 光辉 · 动漫 SDXL{st?.packs.anime.ready ? " ✓" : ""}</option>
                      {guide.checkpoint &&
                        !st?.resources?.checkpoint.includes(
                          guide.checkpoint,
                        ) && (
                          <option value={"local:" + guide.checkpoint}>
                            缺失 · {guide.checkpoint}
                          </option>
                        )}
                      {!!st?.resources?.checkpoint?.length && (
                        <optgroup label="本地 SDXL">
                          {st.resources.checkpoint.map((n) => (
                            <option value={"local:" + n} key={n}>
                              {n}{st.resources.checkInfo?.[n]?.kind==="待确认"?" · 架构待确认":""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
<div className="deviceTip"><small>{best&&hw?<>Krea 推荐 · {kreaModels[best]} · {recent?"有成功记录":low?"优先节省内存":"兼顾精度与占用"}<br/>{hw.gpu} · 空闲显存 {gib(hw.vfree)} / {gib(hw.vram)} · 内存 {gib(hw.ram)}{low&&" · 建议先小图试画"}</>:"暂未读取显卡或显存，可手动选择"}</small>
{best&&(model!=="krea"||variant!==best)&&<button disabled={editLocked} onClick={()=>pickVariant(best)}>采用推荐</button>}</div></>);
const sizeSelect=(<select
                    value={shape.join("×")}
                    aria-label="图片尺寸"
                    onChange={(e) => {
                      if (e.target.value==="custom") showSize(true);
                      else setShape(e.target.value.split("×").map(Number));
                    }}
                  >
                    {model === "anime" && (
                      <option value="512×512">
                        512×512 · 试画（
                        {tunes.draft?.steps ??
                          defaults("anime", 512).steps}{" "}
                        步）
                      </option>
                    )}
                    {!(model==="anime" && shape.join("×")==="512×512") && !sizes.includes(shape.join("×")) &&
                      <option value={shape.join("×")}>{shape.join("×")}</option>}
                    {sizes.map(
                      (s) => (
                        <option key={s}>{s}</option>
                      ),
                    )}
                    <option value="custom">自定义尺寸…</option>
                  </select>);
const actionBar=(<div className="renderBottom">
              {notice}
              <button
                className="primary"
                disabled={
                  editLocked || !!trialInfo || (busy && !ready) || queued >= 12 || limit
                }
                onClick={
                  create && model === "krea" && !testing
                    ? () => show("consent")
                    : !busy && !ready && !create && sample
                      ? pick
                      : run
                }
              >
                {editLocked ? (
                  <LoaderCircle className="spin" />
                ) : !ready && !create && sample ? (
                  <ImagePlus />
                ) : ready ? (
                  <Sparkles />
                ) : (
                  <CloudDownload />
                )}
                {editLocked
                  ? "正在处理"
                  : create && model === "krea" && !testing
                    ? "确认使用 Krea"
                    : (busy || info.paused) && ready
                      ? "加入队列" + (info.paused ? " · 已暂停" : "")
                      : !ready && !create && sample
                        ? "打开自己的图片"
                        : ready
                          ? key==="krea" && copies>1 ? "批量生成 · "+copies+" 张" : !create && many
                            ? "批量增强 · " + pics.length + " 张"
                            : create && mask
                              ? "重绘选区"
                              : refine
                                ? "开始分块精修"
                                : create && draftNoise !== null
                                  ? "开始精修"
                                  : "开始" + title
                          : !st?.runtime
                            ? "准备本地" + (create ? "创作" : "增强")
                            : st.plans[requiredPack].problem
                              ? "查看安装问题"
                              : st.plans[requiredPack].resume
                                ? st.plans[requiredPack].download
                                  ? "继续下载 · " + fmt(st.plans[requiredPack].download)
                                  : "继续校验"
                                : (requiredPack === "kreaStyle" ? "下载画风参考 · " : "下载模型 · ") + fmt(st.plans[requiredPack].download)}
              </button>
              {!busy && !ready && !create && sample ? (
                <button className="tiny sampleInstall" onClick={run}>
                  <CloudDownload />
                  准备本地增强
                </button>
              ) : (
                <small>
                  <ShieldCheck />{" "}
                  {ready
                    ? st?.compact
                      ? "轻量模式 · 仅在本机运行"
                      : "仅在本机运行"
                    : "按需下载 · 不上传图片"}
                </small>
              )}
            </div>);

  const [nativePort, setNativePort] = useState(0);
  const [quickTools, setQuickTools] = useState(false);
  const [nativeError, setNativeError] = useState("");
  const [nativeBusy, setNativeBusy] = useState(false);
  const nativeVisible = board && (create || page === "enhance") && !quickTools &&
    Boolean(nativePort || (st?.hardware.windows && st.runtime));
  useEffect(() => {
    if (!board) setQuickTools(false);
  }, [board]);
  useEffect(() => {
    if (!nativeVisible || nativePort || nativeBusy || nativeError) return;
    setNativeBusy(true);
    call("native-editor", {}).then(({port}) => {
      if (!Number.isInteger(port) || port < 1 || port > 65535)
        throw Error("无效的本机引擎端口");
      setNativePort(port);
    }).catch(e => setNativeError(String(e))).finally(() => setNativeBusy(false));
  }, [nativeVisible, nativePort, nativeBusy, nativeError]);
  async function stopNative() {
    if (!window.confirm("结束引擎会中断原生任务，请先保存工作流。继续吗？")) return;
    try {
      await call("native-editor-stop", {});
      setQuickTools(true);
      setNativePort(0);
      setNativeError("");
    } catch (e) { setNativeError(String(e)) }
  }
  const [wide,setWide]=useState(false);
  const [singlePic,setPreview]=useState<Pic|null>(null);
  const trialResults=<>
    {judging&&<small>正在本机评分…</small>}
    {rank&&rank.base===JSON.stringify([modelName,layers])&&<div className="rack">
      <small>按本机美学分排序 · 点图查看，采用前可比较每层权重。</small>
      <div className="trialGrid">{rank.scores.map((score,i)=>({score,i})).sort((a,b)=>b.score-a.score).map(({score,i})=><div key={rank.files[i]}>
       <button title="查看试画" onClick={async()=>{try{setPreview(await output(rank.files[i]))}catch(e){err(e)}}}><Thumbnail file={rank.files[i]}/></button>
       <small>{i===rank.best?"推荐 ":""}{i===0?"原组 ":""}{score.toFixed(4)}</small>
       <small>{rank.rows[i].map(v=>v.toFixed(2)).join(" · ")}</small>
       <button onClick={async()=>{try{const pic=await output(rank.files[i]);setArt(pic);setLayers(layers.map((l,j)=>({...l,strength:rank.rows[i][j]})));setRank(null);setWide(false);msg("已应用这组权重，可在配方中保存")}catch(e){err(e)}}}>采用此组</button>
      </div>)}</div>
    </div>}
  </>;
  const mixerSession = useMixerSession(layers);
  const mix = <>
    {board&&!wide&&<button className="recipeBtn" onClick={()=>{openBook(true);refresh()}}><Bookmark/>我的配方</button>}
    <Rack pro={board} session={mixerSession} key={modelName} krea={model==="krea"} token={token} call={call} refresh={refresh} folder={()=>folder("loras")} layers={layers} files={st?.loras||[]} info={st?.hints||{}}
       change={l=>{setLayers(l);if(undo?.layers)backup(null)}} addWord={word=>text(t=>t.includes(word)?t:[t.trim(),word].filter(Boolean).join(", "))}
       disabled={busy||judging||!!trialInfo||info.paused||queued>0||!ready||(model==="krea"&&!testing)}
       why={!ready?"请先准备当前生图模型":model==="krea"&&!testing?"请先确认使用 Krea":busy||info.paused||queued>0?"队列空闲后可试画":""}
       trial={rows=>void renderJob(rows)}/>
    {!board&&trialResults}
    {model==="krea"&&<AnimeMix fetchPair={async keys=>{try{for(const name of keys)await call("lora-get",{name})}finally{await refresh()}}} files={st?.loras || []} info={st?.hints || {}} prompt={prompt} apply={(s,m)=>applyPrompt(s,look,light,m)} />}
  </>;
  const promptTools = <>
    <div className="quick writeTools">
      <button className="bordered" onClick={() => popup("words")}>
        中文选词
      </button>
      <button
        className="bordered"
        onClick={() => {
          setReaderStart(undefined);
          popup("reader");
          refresh();
        }}
      >
        <ScanText />
        从图提词
      </button>
      <button
        className="bordered"
        onClick={() => {
          stageWords(null);
          popup("looks");
        }}
      >
        <Palette />
        选画风
      </button>
    </div>
    {look >= 0 && (
      <div className="picked">
        <button onClick={() => popup("looks")}>
          <i style={{ background: styles[look].colors[0] }} />
          {styles[look].name}
          {light ? " · 仅光影" : ""}
        </button>
        <button
          aria-label="移除画风"
          onClick={() => applyPrompt(prompt, -1, false)}
        >
          <X />
        </button>
      </div>
    )}
  </>;
  const references = <>
    {canTile && (
      <div className="tileOption">
        <label className="check">
          <input
            type="checkbox"
            checked={refine}
            onChange={(e) => setTileMode(e.target.checked)}
          />
          分块精修
        </label>
        <small>
          {refine
            ? "4 块依次处理 · 原图配色 " +
              Math.round((tuning.match ?? 0.7) * 100) +
              "%"
            : "分成四块采样，适合显存较小的设备"}
        </small>
      </div>
    )}
    <>
        <label>
          参考图 <small>{styleRef ? "画风参考 · 使用完整图片" : "可选 · 等比居中裁切"}</small>
        </label>
        {imageRef ? (
          <>
          {model === "krea" && (
            <div className="refSettings">
              <select aria-label="参考方式" value={styleRef ? "style" : "image"}
                onChange={e=>{
                  const style = e.target.value === "style";
                  if (style && mask && !window.confirm(tr("切换画风参考会清除选区，继续吗？"))) return;
                  if (!style && extraPhotos.length && !window.confirm(tr("图生图只保留第一张，继续吗？"))) return;
                  if (style) setMask(null);
                  else setExtraPhotos([]);
                  changeGuide({variant, styleRef:style, weight:guide.weight ?? 1});
                  setArt(null);
                }}>
                <option value="image">图生图 · 沿用构图</option>
                <option value="style">画风参考 · 重新构图</option>
              </select>
              {styleRef ? <>
                {referenceStrip}
                {extraPhotos.length >= 2
                  ? <p className="caution">3–6 张为实验模式，显存占用较高，效果不稳时请减至 2 张。</p>
                  : <small>建议 1–2 张，可拖入或粘贴追加。</small>}
                <label>画风参考权重 <span>{(guide.weight ?? 1).toFixed(2)}</span></label>
                <input type="range" aria-label="画风参考权重" min={0.05} max={2} step={0.05}
                  value={guide.weight ?? 1} onChange={e=>changeGuide({...guide, weight:+e.target.value})}/>
                {extraPhotos.length > 0 && <small>所有参考图共用一个权重。</small>}
                <small>{extraPhotos.length ? "本地多图扩展，生成效果取决于模型和显存。" : variant==="kreaInt8" ? "按 Comfy 官方 INT8 示例接入。" : "此精度的画风参考为实验功能，官方示例使用 INT8。"} </small>
                <button className="tiny" onClick={()=>setup("kreaStyle")}>
                  {st?.packs.kreaStyle.ready ? "画风参考组件已就绪" : "安装画风参考 LoRA · 457 MB"}
                </button>
              </> : <>
                <label>重绘强度 <span>{Math.round(denoise*100)}%</span></label>
                <input type="range" min={0.1} max={1} step={0.05} value={denoise}
                  aria-label="重绘强度" onChange={e=>noise(+e.target.value)} />
                {!mask && <button type="button" className="tiny" onClick={()=>noise(0.35)}>保构图精修 · 35%</button>}
                <small>越低越接近参考图，100% 会重新生成。</small>
              </>}
            </div>
          )}
          {ipRef && <div className="refSettings">
            {referenceStrip}
            <small>{guide.guideOnly ? "仅参考人物，从空白画布生成" : "第一张作底图，整组用于人物参考"}</small>
            {professional && <small>{guide.adapter} · {guide.vision} · {guide.combine ?? "average"}</small>}
            {!st?.resources?.plugin && <p className="caution">缺少 IP-Adapter 插件，目前只能导出工作流。</p>}
          </div>}
          <div className="refTools">
            {!groupRef && <button
              className="bordered"
              onClick={() => retouch(imageRef)}
            >
              <Brush />
              {mask ? "修改选区" : "局部重绘"}
            </button>}
            {model === "krea" && !styleRef && !mask &&
              <button className="tiny" onClick={()=>addPhotos.current?.click()}>添加画风参考图</button>}
            {model==="anime" && !mask && !ipRef && adapter && vision &&
              <button className="tiny" onClick={()=>addPhotos.current?.click()}>添加人物参考图</button>}
            <button className="tiny" onClick={pick}>{groupRef && extraPhotos.length ? "更换整组" : "更换参考图"}</button>
            {draftNoise !== null && !mask && !art && (
              <button className="tiny" onClick={returnToDraft}>
                返回试画
              </button>
            )}
            {mask && (
              <button
                className="tiny"
                onClick={() => {
                  if (window.confirm(tr("确定清除当前选区？")))
                    setMask(null);
                }}
              >
                取消选区
              </button>
            )}
            <button
              className="tiny"
              title={groupRef && extraPhotos.length ? "清空参考图" : "移除参考图"}
              aria-label={groupRef && extraPhotos.length ? "清空参考图" : "移除参考图"}
              onClick={() => {
                if (
                  !mask ||
                  window.confirm(
                    tr("移除参考图会清除当前选区，继续吗？"),
                  )
                )
                  setRef(null);
              }}
            >
              <X />
            </button>
          </div>
          </>
        ) : (
          <>
            <button className="bordered" onClick={pick}>
              <ImagePlus />
              导入参考图
            </button>
            <small className="photoHint">{model==="krea" ? "推荐 2 张。多选 2–6 张自动切换到画风参考。" :
              adapter && vision ? "多选 2–6 张使用 IP-Adapter，默认平均融合。" :
              "图生图使用一张底图。多图需另配 IP-Adapter 和 CLIP Vision。"}</small>
          </>
        )}
      </>
  </>;
  const controls = <>
    {model === "anime" && (
      <>
        {imageRef && !selectedGuide?.guideOnly && (
          <>
            <label>
              重绘强度{" "}
              <span>{Math.round(currentNoise * 100)}%</span>
            </label>
            <input
              type="range"
              aria-label="重绘强度"
              min={0.1}
              max={refine ? 0.4 : 1}
              step={refine ? 0.01 : 0.05}
              value={currentNoise}
              onChange={(e) =>
                (refine ? setTileNoise : noise)(+e.target.value)
              }
            />
            <small>
              越低越接近参考图
            </small>
          </>
        )}
        {st?.resources && imageRef && !refine && (
          <Guidance
            pin={() => {
              const n =
                seed ??
                crypto.getRandomValues(new Uint32Array(1))[0];
              seedSet(n);
              msg("人物参考已固定种子 " + n);
            }}
            files={st.resources}
            guide={guide}
            grouped={ipRef && extraPhotos.length > 0}
            professional={professional}
            change={next=>{
              if (extraPhotos.length && !(next.adapter && next.vision)) {
                if (!window.confirm(tr("图生图只保留第一张，继续吗？"))) return;
                setExtraPhotos([]);
              }
              if (next.adapter !== guide.adapter || next.vision !== guide.vision) permit(false);
              changeGuide(next);
            }}
            reference={!!imageRef}
            masked={!!mask}
            refine={refine}
            allow={allowAdapter}
            permit={permit}
            refresh={refresh}
          />
        )}
        {!refine && (
          <Regions
            areas={areas}
            change={setAreas}
            shape={shape}
          />
        )}
        <label>负面提示词</label>
        <textarea
          maxLength={1200}
          value={negative}
          onChange={(e) => neg(e.target.value)}
        />
      </>
    )}
    <label>
      随机种子
      <button onClick={() => seedSet(undefined)}>
        恢复随机
      </button>
    </label>
    <input
      className="field"
      inputMode="numeric"
      value={seed ?? ""}
      placeholder="留空随机生成"
      onChange={(e) => {
        const v = e.target.value;
        if (!v) seedSet(undefined);
        else if (
          /^\d{1,16}$/.test(v) &&
          Number.isSafeInteger(+v)
        )
          seedSet(+v);
      }}
    />
  </>;

  const [showControls, setShowControls] = useState(false);
  useEffect(() => setShowControls(false), [page, board, modelName]);
  const boardPanel = create && showControls && (
    <section className="boardPanel" aria-label="创作设置">
      <div className="rackHead">
        <strong>{model==="anime"?"光辉 XL":"Krea 2"} · 创作设置</strong>
        <button className="bordered" onClick={()=>setShowControls(false)}>完成</button>
      </div>
      <fieldset className="options" disabled={editLocked}>
        {references}
        {controls}
        {promptTools}
      </fieldset>
    </section>
  );
  const stepValue=tuning.steps??defaults(key,shape[0],refine).steps;
  const resultPic=create?art:result;
  const layouts = useRef<Record<string,BoardLayout>>({});
  const boardCards=[
   {title:create?"模型与画面":"原图",tone:"#8ed6c8",x:0,y:0,width:341,body:create?<>
     {modelSelect}{addModel}
     <small>{missing.length?"待准备 · "+missing.join("、"):ready?"模型可用":"请先准备模型"}</small>
      <textarea placeholder="描述你想画的画面…" id="mica-prompt" maxLength={2400} aria-label="画面描述" value={prompt} onChange={e=>text(e.target.value)}/>
      {imageRef&&<img style={{maxHeight:105}} alt="当前参考图" src={imageRef.src}/>}
      {imageRef&&<small>已用 {1+extraPhotos.length} 张图 · {mask?"局部重绘":styleRef?"画风参考":"图生图"}</small>}
      <div className="rackFile"><button onClick={pick}>{imageRef?"更换参考图":"导入参考图"}</button>{imageRef&&<button onClick={()=>setShowControls(true)}>管理与重绘</button>}</div>
      {sizeSelect}
      <div className="rackFile"><button onClick={()=>showSize(true)}>自定义尺寸</button>
      <button onClick={openFlow} disabled={busy}>{stepValue} 步 · 采样设置</button></div>
      {model==="krea"&&<details><summary>更多参数 · {copies} 张</summary>
        <label>步数<input type="number" min="1" max="10000" defaultValue={stepValue} key={stepValue} onBlur={e=>{
           const n=Number(e.target.value); if(Number.isInteger(n)&&n>=1&&n<=10000)applyFlow({...tuning,steps:n},seed);else{e.target.value=String(stepValue);msg("采样步数为 1–10000 的整数")}
        }}/></label>
        {stepValue>40&&<small>高步数会明显增加耗时，Turbo 可先试 8 步。</small>}
        <label>张数<select value={copies} onChange={e=>setCopies(+e.target.value)}>{Array.from({length:12},(_,i)=><option key={i}>{i+1}</option>)}</select></label>
        <label><input type="checkbox" checked={!!tuning.expand} onChange={e=>applyFlow({...tuning,expand:e.target.checked},seed)}/>提示词增强</label>
      </details>}
    </>:<><img src={input.src}/><small>{input.w} × {input.h} · {pics.length} 张</small><button onClick={pick}>导入或替换图片</button></>},
   {title:create?"LoRA 调音台":"增强设置",tone:"#c0affb",x:405,y:0,width:365,body:create?<>
     <button onClick={()=>setWide(true)}>展开调音台</button>
     {!wide&&mix}
     <button onClick={()=>setShowControls(true)}>{model==="anime"?"光辉控制设置":"参考图与创作设置"}</button>
   </>:<>
      <select value={mode} onChange={e=>adjust(e.target.value as "fast"|"detail")}><option value="fast">保真放大 · Real-ESRGAN</option><option value="detail">细节增强 · SeedVR2</option></select>
      <label>倍率<input type="number" value={scaleText} step=".1" onChange={e=>changeScale(e.target.value)}/></label>
      <div className="rackButtons">{[1.5,2,4].map(v=><button key={v} onClick={()=>changeScale(String(v))}>{v}×</button>)}</div>
      <small>{limit?"当前输出尺寸无效，请调整倍率或切到普通版查看原因":sizeInfo}</small>
   </>},
   {title:"结果与导出",tone:"#f0bf82",x:834,y:0,width:340,body:<>
      {create&&!wide&&trialResults}
      {resultPic?<><button title="放大查看" onClick={()=>setPreview(resultPic)}><img alt="当前结果" src={resultPic.src}/></button><small>{resultPic.w} × {resultPic.h}</small>
      <button className="stepMain" onClick={()=>save(resultPic)}>导出 PNG</button>
      {create&&<button onClick={()=>{resetGroup();setInput(resultPic);go("enhance")}}>继续增强与放大</button>}</>:<div className="stepHint"><Images/>{create?"生成的图片会显示在这里":"增强后在这里预览"}</div>}
      <button onClick={()=>{go("gallery");refreshActivity()}}>查看作品</button>
   </>}
  ];
  if (closed)
    return (
      <div className="closed">
        <img src="mark.svg" width="56" />
        <h2>工作室已退出</h2>可以关闭窗口了。
      </div>
    );
  return (
    <div className={"shell " + (dark ? "night" : "")}>
      {upload}
      {(nativeVisible || !!nativePort) && <section className="nativeCanvas" hidden={!nativeVisible}>
        <div className="nativeBar">
          <strong>ImageFusion <span>专业版</span></strong>
          <button onClick={() => setQuickTools(true)}>快捷工具</button>
          <button onClick={() => go("models")}>模型</button>
          <button onClick={() => go("gallery")}>作品</button>
          <button disabled={switching} onClick={() => changeMode(false)}>切到普通版</button>
          {(nativePort > 0 || nativeError) && <button onClick={stopNative}>结束引擎</button>}
        </div>
        {nativeError && <div role="alert">{nativeError}
          <button onClick={() => setNativeError("")}>重试</button></div>}
        {!nativePort && !nativeError && <p role="status">正在启动本机 ComfyUI，加载节点和模型列表…</p>}
        {!!nativePort && <iframe title="ComfyUI 原生工作流" src={"http://127.0.0.1:"+nativePort+"/"}
          allow="clipboard-read; clipboard-write" allowFullScreen/>}
      </section>}
      {wide&&board&&create&&<StudioWindow title="LoRA 调音台" close={()=>setWide(false)}>
        <div className="mixColumns"><section>{mix}</section>
        <section><strong>试画对比</strong>{trialResults}
        {!rank&&!judging&&<p>选用 LoRA 后点「帮我配权重」。试画会使用同一种子，点击图片可放大，点击「采用此组」才会更换权重。</p>}
        {art&&<button title="放大查看" onClick={()=>setPreview(art)}><img alt="当前成图" src={art.src}/></button>}</section></div>
      </StudioWindow>}
      {singlePic&&<StudioWindow title={singlePic.w+" × "+singlePic.h} close={()=>setPreview(null)}>
        <img className="singlePreview" src={singlePic.src} alt="单图预览"/>
        <button onClick={()=>save(singlePic)}>导出 PNG</button>
      </StudioWindow>}
      {adding&&<ModelImport resources={st?.resources} close={()=>setAdding(false)} refresh={refreshModels} openFolder={()=>folder("checkpoints")}/>}
      {create && <input ref={replacePhoto} type="file" hidden
        accept="image/png,image/jpeg,image/webp" onChange={e=>{
          void load(e.target.files, false, replaceAt.current);
          e.target.value="";
        }}/>}
      {create && <input ref={addPhotos} type="file" hidden multiple
        accept="image/png,image/jpeg,image/webp" onChange={e=>{
          void load(e.target.files,true);
          e.target.value="";
        }}/>}
      <header>
        <div className="brand">
          <img src="mark.svg" />
          ImageFusion <span>Studio</span>
        </div>
        <nav>
          {pages.map(([id, label, Icon]) => (
            <button
              key={id}
              onClick={() => {
                go(id);
                if (id === "models") refresh();
                else if (id === "gallery" && st) refreshActivity();
              }}
              className={id === page ? "active" : ""}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          {(create||page==="enhance")&&<button className="quickMode" disabled={!st||switching} title="切换界面模式" onClick={()=>changeMode(!board)}><Workflow/>{board?"切到普通版":"切到专业版"}</button>}
          <button
            className="queueButton"
            title="任务队列"
            onClick={() => {
              show("queue");
              void poll();
            }}
          >
            <ListOrdered />
            {info.paused ? "暂停" : queued || ""}
          </button>
          <button
            className="device"
            onClick={() => {
              refresh();
              show("settings");
            }}
          >
            <em />
            {name || (desktop ? "桌面工作室" : "本地工作室")}
          </button>
          <button
            title={dark ? "切换浅色" : "切换深色"}
            onClick={() => {
              theme(!dark);
              call("theme", { dark: !dark }).catch(err);
            }}
          >
            {dark ? <Sun /> : <Moon />}
          </button>
          <button title="使用指南" onClick={() => show("help")}>
            <CircleHelp />
          </button>
          <button
            title="设置与硬件"
            onClick={() => {
              refresh();
              show("settings");
            }}
          >
            <Settings2 />
          </button>
        </div>
      </header>
      <Projects
        visible={create}
        controls={projects}
        models={Array.from(sessions.current.values(), (d) => d.slot)}
        blocked={busy}
        call={call}
        output={output}
        message={msg}
        {...canvas}
        upload={async (photo) =>
          stageBlob(await asPNG(photo), "/project-image")
        }
        load={projectImage}
        apply={({ recipe: r, photo, extraPhotos, mask, art, models }) => {
          sessions.current.clear();
          expected.current = "";
          for (const slot of models) {
            const q = slot.recipe;
            const id = q.guide?.checkpoint
              ? "local:" + q.guide.checkpoint
              : q.key;
            sessions.current.set(id, {
              slot,
              shape: q.shape,
              seed: q.seed,
              layers: q.layers,
              tunes: {
                [q.refine ? "tiles" : profile(q.key, q.shape)]: q.tuning,
              },
              imageRef: slot.photo,
              extraPhotos: slot.extraPhotos,
              mask: slot.mask,
              art: slot.art,
              denoise: q.refine ? 0.25 : q.denoise,
              tileNoise: q.refine ? q.denoise : 0.22,
              tileMode: q.refine,
              draftNoise: null,
              guide: q.guide || {},
              areas: q.areas || [],
              negative: q.negative,
            });
          }
          setRef(photo, extraPhotos);
          setRecipe(r, true);
          setMask(mask);
          setArt(art);
          noise(r.refine ? 0.25 : r.denoise);
          setTileNoise(r.refine ? r.denoise : 0.22);
          const profileKey = r.refine ? "tiles" : profile(r.key, r.shape);
          setTunes((old) => ({
            ...old,
            anime: {},
            draft: {},
            tiles: {},
            krea: {},
            [profileKey]: r.tuning,
          }));
          remember(null);

          popup(null);
          stageWords(null);
        }}
      />
      {page === "enhance" || create ? board ? <Board key={page} layout={layouts.current[page]} remember={layout=>{layouts.current[page]=layout}} title={create?"创作工作流":"增强工作流"} cards={boardCards} action={actionBar} panel={boardPanel} params={<>{taskHeading}<button onClick={()=>{if(!st?.runtime){go("models");return}setQuickTools(false)}}>{st?.runtime?"原生节点画布":"安装本地引擎"}</button></>}/> : (
        <main>
          <section
            className={"work " + (drag ? "drag" : "")}
            onDragOver={(e) => {
              e.preventDefault();
              highlight(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node))
                highlight(false);
            }}
            onDrop={(e) => {
              e.preventDefault();
              highlight(false);
              load(e.dataTransfer.files, styleRef || ipRef);
            }}
          >
            <div className="topline">
              <div className="filename">
                <FileImage />
                <span>
                  {create
                    ? art?.name || imageRef?.name || "新建画布"
                    : input.name}
                </span>
                {!create && input === example && <small>示例</small>}
                {!create && many && (
                  <small>
                    {pics.indexOf(input) + 1} / {pics.length}
                  </small>
                )}
              </div>
              <div className="row">
                {!create && many && group && outputs.some(Boolean) && (
                  <button
                    className="bordered"
                    onClick={() => batchZip(group).catch(err)}
                  >
                    <Archive />
                    打包导出
                  </button>
                )}
                {(!create || imageRef || art) && (
                  <button
                    className="bordered pickTrigger"
                    title="在多个版本之间局部取用，校验选区外像素"
                    disabled={busy}
                    onClick={openPick}
                  >
                    <Layers2 />
                    局部取用
                  </button>
                )}
                <button
                  className="bordered"
                  title="导出 PNG (Ctrl+E)"
                  disabled={!current && (create || !input.local)}
                  onClick={() => save(current || input)}
                >
                  <Download />
                  导出 PNG
                </button>
              </div>
            </div>
            {!create ? (
              <>
                <Canvas
                  before={input}
                  after={result}
                  sample={sample}
                  change={pick}
                />
                {many && (
                  <div className="strip">
                    {pics.map((p, i) => (
                      <div key={p.src} className={p === input ? "chosen" : ""}>
                        <button
                          title={p.name}
                          onClick={() => switchPic(p, i)}
                          disabled={busy}
                        >
                          <img src={p.src} />
                          {outputs[i] && <Check />}
                        </button>
                        <button
                          disabled={busy}
                          aria-label={"移除第" + (i + 1) + "张"}
                          onClick={() => {
                            const a = pics.filter((x) => x !== p);
                            if (input === p) setInput(a[0]);
                            resetResults();
                            batch(a.length > 1 ? a : []);
                          }}
                        >
                          <X />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="art">
                {art || imageRef ? (
                  <>
                    {art ? (
                      <CreatedImage
                        key={art.src}
                        art={art}
                        reference={imageRef}
                      />
                    ) : (
                      <div
                        className="crop"
                        style={{
                          aspectRatio: shape[0] / shape[1],
                          width:
                            "min(90%, " + (91 * shape[0]) / shape[1] + "cqh)",
                        }}
                      >
                        <img src={imageRef!.src} alt="参考图" style={styleRef ? {objectFit:"contain"} : undefined} />
                        {mask && (
                          <img
                            src={mask.overlay}
                            className="paintPreview"
                            alt="当前选区"
                          />
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    className="sheet"
                    style={{ aspectRatio: shape[0] / shape[1] }}
                  >
                    <Aperture size={42} />
                    <strong>{shape.join(" × ")}</strong>
                    <p>
                      {prompt.trim()
                        ? look >= 0
                          ? styles[look].name + " · 描述已就绪"
                          : "描述已就绪，确认后即可创作"
                        : "选词或写描述，开始本地创作"}
                    </p>
                  </div>
                )}
              </div>
            )}
            {create && art && (
              <div className="artTools">
                {model === "anime" &&
                  !imageRef &&
                  art.w === 512 &&
                  art.h === 512 && (
                    <button
                      className="bordered"
                      disabled={busy}
                      title="以试画为参考，准备 768×768 低强度重绘"
                      onClick={() => prepareRefine(art)}
                    >
                      <Sparkles /> 试画精修
                    </button>
                  )}
                {(
                  <button
                    className="bordered"
                    disabled={busy || !fitsPlane(art.w, art.h)}
                    onClick={() => retouch(art)}
                  >
                    <Brush />
                    {imageRef ? "在成图上修改" : "局部重绘"}
                  </button>
                )}
                <button
                  className="bordered"
                  onClick={() => {
                    resetGroup();
                    setInput(art);
                    go("enhance");
                  }}
                >
                  继续增强 <ArrowRight />
                </button>
              </div>
            )}
            <div className="footnote">
              {!create
                ? sample
                  ? "拖动中线对比 Real-ESRGAN 2× 效果 · 支持拖入或粘贴图片"
                  : result
                    ? "已保存至本地作品 · 按住空格看原图"
                    : "拖入或粘贴图片 · 一次最多 12 张"
                : imageRef && art
                  ? refine
                    ? "按住画面或空格看原试画，松开看精修结果"
                    : "按住画面或空格键，对比重绘前后"
                  : refine
                    ? "4 块依次采样 · 重绘强度 " +
                      Math.round(currentNoise * 100) +
                      "% · 可在高级选项中调整"
                    : draftNoise !== null && !mask
                      ? "以试画为参考 · 重绘强度 " +
                        Math.round(denoise * 100) +
                        "% · 可在高级选项中调整"
                      : imageRef
                        ? mask
                          ? "绿色区域将重绘，其余部分保留"
                          : styleRef ? "画风参考 · 使用完整图片" : "参考图预览 · 等比居中裁切"
                        : "图片只在本机处理"}
            </div>
            {drag && <div className="drop">松开导入图片</div>}
          </section>
          <aside>
            <fieldset className="options" disabled={editLocked}>
              {!create ? (
                <>
                  {taskHeading}
                  <label>
                    增强模式
                    <button disabled={editLocked} onClick={pick}>
                      <Images />
                      批量导入
                    </button>
                  </label>
                  {(["fast", "detail"] as const).map((m, i) => (
                    <button
                      className={"choice " + (mode === m ? "selected" : "")}
                      key={m}
                      onClick={() => adjust(m)}
                      disabled={editLocked}
                    >
                      <div className="sym">{i ? <Sparkles /> : <Zap />}</div>
                      <div>
                        <strong>{i ? "细节增强" : "保真放大"}</strong>
                        <p>{desc[m]}</p>
                      </div>
                      <span className="radio">
                        {mode === m && <Check size={12} />}
                      </span>
                    </button>
                  ))}
                  <div className="scaleHead">
                    <label htmlFor="scale-input">放大倍率</label>
                    <small>{mode === "fast" ? "Real-ESRGAN · 原生 4×" : "SeedVR2 · 目标尺寸"}</small>
                  </div>
                  <div className="factors">
                    {[1.5, 2, 4].map((n) => (
                      <button
                        key={n}
                        disabled={editLocked || oversized || scalePlan(pics, mode, n).blocked}
                        aria-pressed={factor === n}
                        className={factor === n ? "selected" : ""}
                        onClick={() => changeScale(String(n))}
                      >
                        {n}×
                      </button>
                    ))}
                    <div className="scaleInput">
                      <input id="scale-input" type="number" inputMode="decimal"
                        aria-label="自定义放大倍率" min="1" step="any"
                        aria-invalid={plan.blocked} disabled={editLocked || oversized}
                        value={scaleText} placeholder="自定义"
                        onFocus={(e) => e.target.select()}
                        onChange={(e) => changeScale(e.target.value)} />
                      <span>×</span>
                    </div>
                  </div>
                  <div className="dimensions">
                    <span>
                      {input.w} × {input.h}
                    </span>
                    <ArrowRight size={15} />
                    <b>{sizeInfo}</b>
                  </div>
                  {limit ? (
                    <p className="caution" role="alert">
                      {oversized ? "再次增强需要满足输入限制。" + inputHint
                        : !plan.valid ? "请输入至少 1 倍的倍率，支持小数。"
                        : plan.tiny ? "SeedVR2 的目标短边至少为 2 px。"
                        : (many ? "第 " + (plan.edge + 1) + " 张超限。" : "") +
                          "缩放节点单边最多 16384 px，" + (many ? "本批" : "本图") +
                          "建议不超过 " + plan.max + "×。" +
                          (mode === "fast" && plan.max < 4 ? "原生 4× 可直接输出。" : "")}
                    </p>
                  ) : (
                    <>
                      {mode === "fast" && factor !== 4 && (
                        <small className="scaleHint">{factor > 4
                          ? "超过 4× 的部分由插值放大，不会增加模型细节。"
                          : "先按原生 4× 处理，再缩至目标尺寸。"}</small>
                      )}
                      {plan.heavy && (
                        <p className="caution" role="status">
                          {mode === "detail"
                            ? "大图会占用较多显存，可直接尝试。显存不足时请降低倍率。"
                            : "原生 4× 处理需要较多内存，可直接尝试。内存不足时请缩小原图。"}
                        </p>
                      )}
                    </>
                  )}
                  <div className="bridgeActions">
                    <strong>
                      {many ? "用当前这张图创作" : "用这张图创作"}
                    </strong>
                    <div className="quick">
                      <button
                        className="bordered"
                        onClick={readCurrent}
                        title="提取原图描述，不把它设为参考图"
                      >
                        <ScanText />
                        提取描述
                      </button>
                      <button
                        className="bordered"
                        disabled={oversized}
                        onClick={() =>
                          imageRef
                            ? show("replaceRef")
                            : fromEnhance()
                        }
                        title="保留画面构图，进入创作"
                      >
                        <ImagePlus />
                        用作参考
                      </button>
                    </div>
                  </div>
                  <div className="info">
                      <div>
                        <Layers />
                        推理模型
                      </div>
                      <strong>{st?.packs[mode].title || "…"}</strong>
                      <p>{st?.packs[mode].precision}</p>
                  </div>
                  {(input !== example || !sample) && (
                    <button
                      className="tiny"
                      disabled={editLocked}
                      onClick={() => {
                        resetGroup();
                        setInput(example);
                        setResult(exampleResult);
                        choose("fast");
                        scale(2);
                      }}
                    >
                      重新查看示例
                    </button>
                  )}
                </>
              ) : (
                <>
                  {taskHeading}
                  <div className="modelPicker">
                    <div>
                      <label htmlFor="drawing-model">模型</label>
                      <div className="modelActions">
                        {addModel}
                        <button
                          className="tiny"
                          title="刷新 data/models/checkpoints"
                          onClick={refreshModels}
                        >
                          <RefreshCw />
                          刷新
                        </button>
                      </div>
                    </div>
                    {modelSelect}
                    <div>
                      <small>
                        {model === "krea"
                          ? "文生图 · 图生图 · 重绘"
                          : guide.checkpoint
                            ? "自备 SDXL · 仅加载可信文件"
                            : "文生图 · 图生图 · 重绘"}
                      </small>
                      {st && !guide.checkpoint && (
                        <button className="tiny" onClick={() => setup(model === "krea" ? variant : model)}>
                          {st.packs[model === "krea" ? variant : model].ready ? "已就绪" : "安装详情"}
                        </button>
                      )}
                    </div>
                    {!!missing.length && <small className="missingParts">缺少组件 · {missing.join("、")}</small>}
                    {selectedGuide?.adapter && <button className="tiny" type="button" onClick={()=>{
                      const advanced = document.querySelector<HTMLDetailsElement>("details.advanced");
                      const controls = document.querySelector<HTMLDetailsElement>("details.guidance");
                      if(advanced) advanced.open=true;
                      if(controls) {controls.open=true;setTimeout(()=>controls.scrollIntoView({block:"center"}),80);}
                    }}>{st?.resources.plugin && !allowAdapter ? "确认插件信任" : "查看参考控制"}</button>}
                    {!!hw?.vram && <small className="memoryNote">
                      可用 / 总显存　{gib(hw.vfree)} / {gib(hw.vram)}
                      {peak && <> · 同配置近期整卡峰值　{gib(peak.vramPeak || 0)}</>}
                    </small>}
                    <div className="proMeta">
                      <span>{shape.join(" × ")} px · {((shape[0]*shape[1])/1e6).toFixed(2)} MP</span>
                      <span>{tuning.steps ?? defaults(model,slot==="draft" ? 512 : 0,refine).steps} 步 · {tuning.sampler ?? defaults(model,0).sampler} · {tuning.scheduler ?? defaults(model,0).scheduler}
                        {model==="anime" ? " · CFG " + (tuning.cfg ?? 5.5) : " · CFG 1"}</span>
                      <small>{model==="krea" ? "Turbo 使用固定引导，负面提示词不参与采样。" :
                        "区域提示词、参考控制与负面提示词见高级选项。"}</small>
                    </div>
                    {model === "krea" && (
                      <label className="check">
                        <input
                          type="checkbox"
                          aria-label="本次允许实验模型"
                          checked={testing}
                          onChange={(e) => optIn(e.target.checked)}
                        />
                        确认使用 Krea · 显存需求随尺寸变化
                      </label>
                    )}
                  </div>
                  {model === "krea" && <div className="kreaBatch">
                    <label className="check">
                      <input type="checkbox" checked={!!tuning.expand}
                        onChange={e => {
                          const next = {...tuning};
                          if(e.target.checked) next.expand = true;
                          else delete next.expand;
                          setTunes(old => ({...old, [slot]:next}));
                        }} />
                      提示词增强
                    </label>
                    <label>出图数量
                      <select value={copies} onChange={e=>setCopies(Number(e.target.value))}>
                        {Array.from({length:12},(_,i)=><option key={i} value={i+1}>{i+1} 张</option>)}
                      </select>
                    </label>
                    {tuning.expand && <small>用本地 Qwen 扩写描述，保留原稿。引擎缺少扩写功能时，关闭此项即可直接生图。</small>}
                    {copies>1 && <small>逐张生成，{seed == null ? "每张随机种子" : "种子逐张加 1"}。画布预览首张，全部保存在作品中。</small>}
                  </div>}
                  {mix}
                  {promptTools}
                  <div className="draftTitle">
                    <label htmlFor="mica-prompt">画面描述</label>
                    <button
                      className="tiny"
                      onClick={() => {
                        openBook(true);
                        refresh();
                      }}
                    >
                      <Bookmark /> 配方
                    </button>
                    <button
                      className="tiny"
                      onClick={() =>
                        text(
                          model === "anime"
                            ? "two friends, yukata, summer festival, fireworks, night sky, floral patterns, hair ornaments, warm light, anime illustration"
                            : "Two friends in floral yukata watch fireworks at a summer festival, soft warm light against a deep blue night sky, anime illustration.",
                        )
                      }
                    >
                      填入示例
                    </button>
                  </div>
                  <textarea
                    id="mica-prompt"
                    maxLength={2400}
                    value={prompt}
                    onChange={(e) => {
                      text(e.target.value);
                      backup(null);
                    }}
                    placeholder={
                      model === "anime"
                        ? "推荐英文标签，用逗号分隔…"
                        : "用英文描述你想要的场景…"
                    }
                  />
                  {canUndoRecipe && (
                    <button className="tiny mt-2" onClick={undoRecipe}>
                      撤销配方
                    </button>
                  )}
                  {undo && (
                    <button
                      className="tiny mt-2"
                      onClick={() => {
                        text(undo.prompt);
                        select(undo.look);
                        lighting(undo.light);
                        if (undo.layers) setLayers(undo.layers);
                        backup(null);
                      }}
                    >
                      撤销上次填入
                    </button>
                  )}
                  {look >= 0 && prompt.trim() && (
                    <details className="finaltext">
                      <summary>查看合并后的提示词</summary>
                      <p>{combined}</p>
                      <button
                        className="tiny"
                        onClick={() =>
                          navigator.clipboard
                            .writeText(combined)
                            .then(() => msg("已复制"))
                            .catch(err)
                        }
                      >
                        <Copy />
                        复制
                      </button>
                    </details>
                  )}
                  <label>
                    图片尺寸
                    <button onClick={()=>showSize(true)}>自定义尺寸</button>
                    {shape[0]!==shape[1] && <button title="交换宽高" onClick={()=>setShape([shape[1],shape[0]])}>⇄ 横竖互换</button>}
                    {model === "anime" &&
                      st?.compact &&
                      shape.join("×") !== "512×512" &&
                      !imageRef && (
                        <button
                          onClick={() => {
                            setArt(null);
                            resize([512, 512]);
                          }}
                        >
                          先试画 512
                        </button>
                      )}
                  </label>
                  {sizeSelect}
                  <SizeHint shape={shape} anime={model==="anime"}/>
                  {references}
                  <details
                    className="advanced"
                    onToggle={(e) => {
                      const el = e.currentTarget;
                      if (el.open)
                        requestAnimationFrame(() =>
                          el.scrollIntoView({ block: "center" }),
                        );
                    }}
                  >
                    <summary>
                      <SlidersHorizontal size={16} />
                      高级选项
                      <small>
                        {model === "anime"
                          ? activeGuide?.checkpoint
                            ? "自选 SDXL"
                            : "光辉 XL"
                          : "Krea 2 Turbo"}
                        {layers.length ? " · " + layers.length + " LoRA" : ""}
                      </small>
                      <ChevronDown size={15} />
                    </summary>
                  {controls}
                    <Mixer
                      sizes={st?.loraSizes || {}}
                      files={st?.loras || []}
                      info={st?.hints || {}}
                      draft={prompt}
                      insert={applyPrompt}
                      layers={layers}
                      change={(l) => {
                        setLayers(l);
                        if (undo?.layers) backup(null);
                      }}
                      look={look}
                      open={() => folder("loras")}
                      reload={refresh}
                      krea={model === "krea"}
                    />
                  </details>
                </>
              )}
            </fieldset>
            {actionBar}
          </aside>
        </main>
      ) : (
        <section className="list">
          <div className="wrap">
            <div className="flex items-center justify-between">
              <h1>{page === "models" ? "模型管理" : "本地作品"}</h1>{page==="models"&&addModel}
              <button
                className="bordered"
                onClick={() => folder(page === "models" ? "models" : "output")}
              >
                <FolderOpen />
                打开目录
              </button>
            </div>
            {notice}
            {page === "models" ? (
              <>
                {st && hw && (
                  <Maintenance<Key>
                    packs={st.packs}
                    busy={busy}
                    job={job}
                    start={start}
                    setup={setup}
                    device={[
                      hw.gpu || "未识别显卡",
                      "显存 " + gib(hw.vram),
                      "内存 " + gib(hw.ram),
                      "磁盘可用 " + gib(hw.disk),
                      st.compact ? "省显存模式" : "标准模式",
                    ].join(" · ")}
                  />
                )}
                <p>
                  逐项安装，下载前可查看完整文件清单。文件通过 SHA-256
                  校验后才会加载。
                </p>
                <article>
                  <div className="sym">
                    <Cpu />
                  </div>
                  <div>
                    <h3>ComfyUI Portable</h3>
                    <p>本地引擎 · v0.50.0 · Windows NVIDIA</p>
                  </div>
                  <small>{installSize("runtime", "约 1.97 GB")}</small>
                  <button className="bordered" onClick={() => setup("runtime")}>
                    {installStatus("runtime", !!st?.runtime, "安装")}
                    <ChevronRight />
                  </button>
                </article>
                {st &&
                  Object.entries(st.packs)
                    .sort(
                      ([a], [b]) => Number(b === "krea") - Number(a === "krea"),
                    )
                    .map(([k, m]) => (
                      <article key={k}>
                        <div className="sym">
                          <Layers />
                        </div>
                        <div>
                          <h3>
                            {m.title} {k === "krea" && <small>实验</small>}
                          </h3>
                          <p>
                            {m.precision} · {desc[k as Key]}
                          </p>
                        </div>
                        <small>{installSize(k as Key, size(m))}</small>
                        <button
                          className="bordered"
                          onClick={() => setup(k as Key)}
                        >
                          {installStatus(k as Key, m.ready, "详情")}
                          <ChevronRight />
                        </button>
                      </article>
                    ))}
              </>
            ) : (
              <>
                <div className="row gallerytools">
                  <input className="field" type="search" maxLength={2400}
                    placeholder="搜索提示词、文件名或模型" value={query}
                    onChange={e=>{ search(e.target.value); firstPage(); }} />
                  <button className="bordered" aria-pressed={stars}
                    onClick={()=>{starOnly(!stars); firstPage();}}>
                    <Star fill={stars ? "currentColor" : "none"} />仅看收藏
                  </button>
                  <button className="bordered" aria-pressed={trash}
                    onClick={()=>{setTrash(!trash);search("");starOnly(false);firstPage();}}>
                    <Trash2/>{trash ? "返回作品" : "回收站"}
                  </button>
                  {undoDelete && !trash && <button className="bordered" disabled={busy}
                    onClick={()=>recover(undoDelete)}>撤销删除</button>}
                </div>
                {trash && <p>可恢复本版本起删除的作品。旧版删除的图片仍在 data/trash。</p>}
                {(cursors.length>0 || shelf?.before) && <div className="row gallerytools">
                  <button className="bordered" disabled={!cursors.length || reading}
                    onClick={()=>{setShelf(null);setPages(p=>p.slice(0,-1));}}>上一页</button>
                  <span>{cursors.length+1}</span>
                  <button className="bordered" disabled={!shelf?.before || reading}
                    onClick={()=>{if (shelf?.before) {setPages([...cursors,shelf.before]);setShelf(null);}}}>下一页</button>
                </div>}
                {!st || (!st.gallery.length && !trash && !query && !stars && !visible.length) ? (
                  <div className="empty">
                    <Images size={40} />
                    你的第一张作品将出现在这里
                    <button className="bordered" onClick={() => go("enhance")}>
                      去增强 <ArrowRight />
                    </button>
                  </div>
                ) : (
                  <div className="gallery">
                    {!visible.length && <p>{reading ? "正在读取…" : trash && !query && !stars ? "回收站为空" : "没有符合条件的作品"}</p>}
                    {trash ? visible.map(h=>
                      <div key={h.token}>
                        <button title="恢复作品" disabled={busy} onClick={()=>recover(h.token!)}>
                          <Thumbnail file={"trash/"+h.token+"-"+h.file} version={h.previewVersion}/>
                        </button>
                        <div className="row">
                          <span title={h.prompt || h.file}>{h.file}</span>
                          <button disabled={busy} onClick={()=>recover(h.token!)}>恢复作品</button>
                        </div>
                      </div>
                    ) : null}
                    {!trash && visible.map((h) => (
                      <div key={h.file}>
                        <button title="预览作品" onClick={() => view(h)}>
                          <Thumbnail
                            key={h.previewVersion}
                            file={h.file}
                            version={h.previewVersion}
                          />
                        </button>
                        <div className="flex justify-between items-center">
                          <span
                            title={
                              (h.prompt || h.file) +
                              (h.rescue
                                ? " · 省显存重试"
                                : h.compact
                                  ? " · 轻量模式"
                                  : "")
                            }
                          >
                            {artLabel(h, st)}{" "}
                            {h.seconds !== undefined && (
                              <small>{Math.ceil(h.seconds)} 秒</small>
                            )}
                          </span>
                          <div className="row">
                            {h.group &&
                              visible.concat(st.gallery).some(
                                (x) => x.file !== h.file && x.group === h.group,
                              ) && (
                                <button
                                  title="导出本批次"
                                  onClick={() => batchZip(h.group!).catch(err)}
                                >
                                  <Archive />
                                </button>
                              )}
                            <button
                              title={h.star ? "取消收藏" : "收藏"}
                              aria-pressed={!!h.star}
                              onClick={() => favorite(h)}
                            >
                              <Star fill={h.star ? "currentColor" : "none"} />
                            </button>
                            <button
                              title="导出"
                              onClick={() =>
                                output(h.file)
                                  .then((pic) => {
                                    save(pic);
                                    setTimeout(
                                      () => URL.revokeObjectURL(pic.src),
                                      30000,
                                    );
                                  })
                                  .catch(err)
                              }
                            >
                              <Download />
                            </button>
                            <button className="deleteArt" title="删除作品" aria-label="删除作品"
                              onClick={() => removeArt(h)}><Trash2 /></button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      )}
      {sizeOpen && <CustomSize anime={model==="anime"} shape={shape} source={imageRef} close={()=>showSize(false)}
        apply={n => {if (setShape(n)) showSize(false);}}/>}
      {preview && (
        <GalleryView
          entry={preview}
          remove={() => removeArt(preview)}
          close={() => view(null)}
          disabled={busy}
          edit={async () => {
            await restore(preview);
            view(null);
          }}
        />
      )}
      {pair && (
        <Pick
          pair={pair}
          close={() => setPair(null)}
          get={async (file) => (await api("output/" + file)).blob()}
          save={storeComposition}
          recent={
            st
              ? st.gallery
                  .filter(
                    (h) =>
                      h.file !== pair.base.local &&
                      h.file !== pair.variant?.local &&
                      sameSize(
                        h,
                        (pair.variant || pair.base).w,
                        (pair.variant || pair.base).h,
                      ),
                  )
                  .slice(0, 24)
                  .map((h) => ({ file: h.file, label: artLabel(h, st) }))
              : []
          }
        />
      )}
      {book && (
        <Presets
          current={currentRecipe()}
          masked={!!mask}
          reference={imageRef ?? undefined}
          files={st?.loras ?? []}
          call={call}
          close={() => openBook(false)}
          apply={applyRecipe}
        />
      )}
      {flow && (
        <WorkflowDialog
          data={flow}
          close={() => setFlow(null)}
          apply={applyFlow}
          stage={stageBlob}
          api={api}
        />
      )}
      {edit && (
        <LocalEdit
          photo={edit}
          shape={shape}
          existing={edit === imageRef ? mask : null}
          close={() => retouch(null)}
          apply={(m) => {
            if (model === "krea") changeGuide({variant});
            setExtraPhotos([]);
            setReference(edit);
            setTileMode(false);
            setDraftNoise(null);
            setMask(m);
            setArt(null);
            retouch(null);
            msg("选区已保存，确认描述后点「重绘选区」");
          }}
        />
      )}
      {panel && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) dismissPanel();
          }}
        >
          {(panel === "looks" || pendingWords !== null) && (
            <Looks
              draft={pendingWords ?? prompt}
              look={look}
              light={light}
              krea={model === "krea"}
              close={dismissPanel}
              returnTo={
                pendingWords === null
                  ? undefined
                  : panel === "words"
                    ? "返回选词"
                    : "返回提词"
              }
              use={applyPrompt}
              msg={msg}
            />
          )}
          <div style={{ display: pendingWords === null ? "contents" : "none" }}>
            {panel === "words" ? (
              <Words
                draft={prompt}
                close={() => popup(null)}
                apply={applyPrompt}
                next={toLooks}
              />
            ) : (
              panel === "reader" && (
                <Reader
                  initial={readerStart}
                  next={toLooks}
                  token={token}
                  files={st?.loras || []}
                  info={st?.hints || {}}
                  layers={layers}
                  draft={prompt}
                  look={look}
                  light={light}
                  krea={model === "krea"}
                  close={() => popup(null)}
                  use={applyPrompt}
                  msg={msg}
                  src={
                    imageRef?.src ||
                    art?.src ||
                    (input !== example ? input.src : undefined)
                  }
                  installed={!!st?.packs.tagger?.ready}
                  busy={busy}
                  cancel={() => call("cancel", { id: job.id }).catch(err)}
                  install={() => start({ action: "install", key: "tagger" })}
                  error={failed ? job.label : undefined}
                  progress={
                    job.label +
                    (job.total
                      ? " · " +
                        Math.round((100 * (job.done || 0)) / job.total) +
                        "%"
                      : "")
                  }
                />
              )
            )}
          </div>
        </div>
      )}
      {dialog && (
        <div
          className="overlay"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show(null);
          }}
        >
          <div className="modal" role="dialog" aria-modal="true">
            <button
              className="close"
              onClick={() => show(null)}
              aria-label="关闭"
            >
              <X />
            </button>
            {dialog === "consent" ? (
              <>
                <h2>使用 Krea 2 Turbo？</h2>
                <p>当前精度 {kreaModels[variant]}</p>
                <p>大画布和参考图会增加内存占用。确认仅在本窗口有效，不会自动下载或生图。</p>
                <button
                  className="primary"
                  onClick={() => {
                    optIn(true);
                    show(null);
                  }}
                >
                  本窗口确认使用
                </button>
                <button className="tiny" onClick={() => show(null)}>
                  取消
                </button>
              </>
            ) : dialog === "queue" ? (
              <>
              {job.state === "busy" && job.action === "run" ?
                <button className="bordered" onClick={()=>queueControl("release",job.id)}>停止生成并释放显存</button> :
                <p>每次生成任务结束后，工作室自动关闭推理进程并释放显存。</p>}
              <QueuePanel
                info={info}
                titles={st?.packs || {}}
                active={job.state === "busy" ? job.label : undefined}
                control={queueControl}
                cancel={() => call("cancel", { id: job.id }).catch(err)}
              />
              </>
            ) : dialog === "replaceRef" ? (
              <>
                <h2>用当前图片作参考？</h2>
                <p>
                  原有描述会保留。
                  这会替换创作页的参考图并清除原选区。
                  已保存的作品不受影响。
                </p>
                <button className="primary" onClick={fromEnhance}>
                  继续创作
                </button>
                <button className="tiny" onClick={() => show(null)}>
                  取消
                </button>
              </>
            ) : dialog === "help" ? (
              <>
                <h2>从一张图片开始</h2>
                <p>v2.1.4 最终版 · 此后原作者不再维护。欢迎按 MIT 许可 Fork 继续开发。</p>
                <h3>专业版原生节点画布</h3><p>安装本地引擎后，切到专业版直接进入 ComfyUI。点「快捷工具」打开三栏工具和 LoRA 自动试调，点「原生节点画布」返回。双击空白处查找节点，拖动端口连线。仅安装可信的自定义节点，它们会在本机执行。切换模式会保留原生画布和任务，结束引擎前请保存工作流。</p>
                <h3>01　打开图片</h3>
                <p>
                  拖入或粘贴图片。选「提取描述」可接着选画风，选「用作参考」会保留部分原图构图。没有素材时，在创作页用「中文选词」写描述。
                </p>
                <h3>体验对比</h3>
                <p>
                  「夏夜花火」左侧为输入图，右侧为 Real-ESRGAN
                  两倍超分结果。放大画布后仍可拖动中线对比。
                </p>
                <h3>局部取用</h3>
                <p>
                  点画布上方的「局部取用」。用取用笔留下增强版的细节，还原笔恢复底图。也能添加同尺寸改图。按空格看当前来源。校验以本次底图为准，放大后对照的是目标尺寸的普通缩放图。
                </p>
                <h3>02　准备模型</h3>
                <p>
                  在「模型」安装本地引擎和需要的模型。建议先选 Real-ESRGAN
                  Anime。首次下载需要联网，之后可以离线处理。
                </p>
                <p>已有 SDXL 整合底模？点「添加模型」复制文件或连接已有目录，刷新后在绘画模型列表中选择。架构待确认时先核对模型说明。Krea 请从模型页按精度安装。</p>
                <h3>03　导入与导出</h3>
                <p>
                  可拖入或粘贴，增强保留透明度，参考图铺白底。每批最多 12
                  张，倍率可输入小数。完成后导出
                  PNG，作品自动保留在本机。
                </p>
                <h3>04　开始创作</h3>
                <p>
                  截图可在「从图提词」中框选画面。选择画风时可以保留自己写的描述。在创作页顶部切换模型。若使用
                  LoRA，在「LoRA 库」导入与底模匹配的文件。光辉与 Krea 分开选用。先用小图试调，再根据对比图决定是否应用推荐权重。评分仅供参考。
                </p><p>顶部切换普通版和专业版会带上当前创作。专业版可拖动节点标题、滚轮缩放、拖动空白处平移。点「展开调音台」可对照试画调整单层权重。点缩略图放大，点「采用此组」才会应用权重。大图增强可以在任务队列查看进度或停止。
                </p>
                <h3>05　试画与局部重绘</h3>
                <p>
                  光辉可选 512×512
                  试画。文生图试画完成后，点「试画精修」可把成图带到
                  768×768，确认再运行。导入参考图后点「局部重绘」，用画笔涂出想改的区域。确认选区和描述后再执行。换尺寸会清除选区。
                </p>
                <h3>06　分块精修</h3>
                <p>
                  使用 512 方图作参考时，选 768 或 1024
                  方图即可勾选。每块独立采样，过渡处混合。可能出现接痕，先从 768
                  试起。专业版可调整原图配色强度。
                </p>
                <h3>07　切换界面</h3>
                <p>
                  普通版提供完整面板，专业版可拖动、缩放节点。两种视图都可以点「工作流」调参并导出，切换时保留当前设置。
                </p>
                <h3>08　复用配方</h3>
                <p>
                  点画面描述旁的「配方」，命名后点「保存当前」。下次可以整套使用，或勾选「保留当前画面描述」。配方存在本机，不保存图片和选区。
                </p>
                <button className="primary" onClick={() => show(null)}>
                  知道了
                </button>
              </>
            ) : dialog === "settings" ? (
              <>
                <h2>设置</h2>
                <label className="langLabel">
                  Language · 语言 · 言語
                  <select
                    aria-label="Language"
                    value={st?.language || "zh-CN"}
                    onChange={async (e) => {
                      const id = e.target.value as Language;
                      try {
                        await call("language", { language: id });
                        language(id);
                        sync((old) => (old ? { ...old, language: id } : old));
                      } catch (error) {
                        err(error);
                      }
                    }}
                  >
                    <option value="zh-CN">简体中文</option>
                    <option value="en">English</option>
                    <option value="ja">日本語</option>
                  </select>
                </label>
                <ModeChoice
                  pro={board}
                  busy={switching || !st}
                  change={changeMode}
                />
                <h3>本机信息</h3>
                <p>
                  ImageFusion Studio　2.1.4 ·{" "}
                  {desktop ? "桌面版 · WebView2" : "浏览器模式"}
                </p>
                {desktop && (
                  <p>
                    Ctrl + O 打开图片，创作页 Ctrl + S 保存工程，Ctrl + E
                    导出当前结果。任务进行时关闭窗口会最小化，停止任务并退出请用下方的「退出工作室」。
                  </p>
                )}
                <section className="spec">
                  {[
                    ["独立显卡", hw?.gpu || "未检测到 NVIDIA"],
                    [
                      "可用 / 总显存",
                      hw?.vram
                        ? gib(hw.vfree) + " / " + gib(hw.vram)
                        : "未识别",
                    ],
                    [
                      "可用 / 总内存",
                      hw?.ram ? gib(hw.free) + " / " + gib(hw.ram) : "未识别",
                    ],
                    ["可用磁盘", hw ? gib(hw.disk) : "—"],
                    ["引擎", st?.runtime ? "已安装" : "未安装"],
                  ].map(([x, y]) => (
                    <div key={x}>
                      <span>{x}</span>
                      <strong>{y}</strong>
                    </div>
                  ))}
                </section>
                <p>
                  单次只运行一个任务。任务结束后关闭推理进程，释放资源。再次启动会需要一些时间。
                </p>
                {st?.compact && (
                  <p className="lite">
                    <Zap />
                    自动轻量模式 · 逐张处理，分块编解码
                  </p>
                )}
                {st && latest && (
                  <section className="diag">
                    <div className="row">
                      <strong>最近任务 · {st.packs[latest.key]?.title}</strong>
                      <button
                        className="tiny"
                        onClick={() => {
                          const a = document.createElement("a");
                          const u = URL.createObjectURL(
                            new Blob([JSON.stringify(st.runs, null, 2)], {
                              type: "application/json",
                            }),
                          );
                          a.href = u;
                          a.download = "ImageFusion-runs.json";
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(u), 30000);
                        }}
                      >
                        <Download />
                        导出记录
                      </button>
                    </div>
                    <p>
                      {latest.state === "success"
                        ? "成功"
                        : latest.state === "cancelled"
                          ? "已取消"
                          : "未完成"}{" "}
                      · {latest.duration} 秒 · 保存 {latest.completed} 张
                      {latest.retry ? " · 尝试过省显存重试" : ""}
                    </p>
                    {!!(latest.samples || latest.gpuSamples) && (
                      <p>
                        整机占用采样最高值
                        <br />
                        显存 {gib(latest.vramPeak || 0)} · 内存{" "}
                        {gib(latest.ramPeak || 0)}
                      </p>
                    )}
                    <p>
                      最近 10
                      次任务保存在本机，记录不含图片、路径和提示词。采样可能漏掉瞬时峰值。
                    </p>
                  </section>
                )}
                {st?.runtime && (
                  <div className="diag">
                    <div className="row">
                      <strong>本地引擎</strong>
                      <button
                        className="bordered"
                        disabled={busy || !hw?.windows}
                        onClick={() =>
                          start({ action: "check", key: "runtime" })
                        }
                      >
                        <Cpu />
                        检测环境
                      </button>
                    </div>
                    {st.diagnostics ? (
                      <p>
                        CUDA {st.diagnostics.cuda} · PyTorch{" "}
                        {st.diagnostics.torch}
                        <br />
                        {Object.keys(st.diagnostics.missing).length
                          ? "缺少 " +
                            Object.values(st.diagnostics.missing)
                              .flat()
                              .join("、")
                          : "显卡计算和工作流节点检查通过"}
                      </p>
                    ) : (
                      <p>检测显卡计算和工作流节点，不下载模型。</p>
                    )}
                  </div>
                )}
                <div className="flex gap-3 mt-5">
                  <button
                    className="bordered"
                    onClick={() => {
                      refresh();
                      msg("正在重新读取硬件");
                    }}
                  >
                    <RefreshCw />
                    刷新
                  </button>
                  <button className="bordered" onClick={() => show("exit")}>
                    <Power />
                    退出工作室
                  </button>
                </div>
              </>
            ) : dialog === "exit" ? (
              <>
                <h2>退出工作室？</h2>
                <p>
                  {background
                    ? "将停止当前任务并清空等待队列。未完成的下载可以稍后继续。"
                    : "将停止本地服务，已保存的图片不会丢失。"}
                </p>
                <button
                  className="primary"
                  onClick={() =>
                    projects.current
                      ?.flush()
                      .then((ok) => {
                        if (!ok) {
                          show(null);
                          return;
                        }
                        return call("quit", {}).then(() => {
                          releaseWindow();
                          end(true);
                        });
                      })
                      .catch(err)
                  }
                >
                  确认退出
                </button>
              </>
            ) : dialog === "offline" ? (
              <>
                <h2>未连接本地服务</h2>
                <p>请解压完整文件夹后使用 Start.cmd 启动软件。</p>
              </>
            ) : (
              <>
                <h2>{target?.title || "安装本地引擎"}</h2>
                {target ? (
                  <>
                    <p>
                      {target.precision} · {desc[dialog as Key]}
                    </p>
                    <div className="files">
                      {target.files.map((f) => (
                        <div key={f.file}>
                          <span>{f.file}</span>
                          <b>{fmt(f.size)}</b>
                        </div>
                      ))}
                    </div>
                    <p>
                      文件合计 {size(target)}。已有文件通过校验后会复用。请先阅读
                      <a target="_blank" rel="noreferrer" href={target.source}>
                        模型说明与许可 ↗
                      </a>
                      。已下载的权重可按清单目录放入 data/models。
                    </p>
                    {dialog?.startsWith("krea") && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={testing}
                          onChange={(e) => optIn(e.target.checked)}
                        />
                        确认试用 Krea，了解内存不足可能导致任务失败
                      </label>
                    )}
                  </>
                ) : (
                  <>
                    <p>Windows x64 · NVIDIA 显卡</p>
                    <div className="files">
                      <div>
                        ComfyUI Portable v0.50.0 <b>约 1.97 GB</b>
                      </div>
                      <div>
                        7-Zip 解压工具 <b>0.60 MB</b>
                      </div>
                    </div>
                    <p>
                      从 GitHub 官方发布页下载并校验，自动解压至
                      data/runtime。仅安装引擎需预留 13 GB。
                      {optional && withModel
                        ? "含模型建议预留 " +
                          Math.ceil(
                            13 +
                              optional.files.reduce((n, f) => n + f.size, 0) /
                                1e9,
                          ) +
                          " GB。"
                        : "本次只下载引擎。"}
                    </p>
                    {optional && (
                      <>
                        <label className="check">
                          <input
                            type="checkbox"
                            checked={withModel}
                            onChange={(e) => bundle(e.target.checked)}
                          />
                          同时安装 {optional.title} · {size(optional)}
                        </label>
                        {withModel && (
                          <p>
                            {optional.precision} · 仅添加当前模型。
                            <a
                              target="_blank"
                              rel="noreferrer"
                              href={optional.source}
                            >
                              模型说明与许可 ↗
                            </a>
                          </p>
                        )}
                      </>
                    )}
                    {!hw?.gpu && (
                      <p className="caution">
                        暂未检测到 NVIDIA 独显，请先检查驱动。
                      </p>
                    )}
                  </>
                )}
                {estimate && (
                  <div className="checkPlan">
                    <span>
                      本次还需下载{" "}
                      <strong>
                        {downloadBytes ? fmt(downloadBytes) : "0 B"}
                      </strong>
                    </span>
                    <span>
                      磁盘可用 <strong>{fmt(hw?.disk || 0)}</strong>
                    </span>
                    {(!!estimate.resume || !!extraPlan?.resume) && (
                      <small>
                        已保留 {fmt(estimate.resume + (extraPlan?.resume || 0))}
                        {downloadBytes ? "，可继续下载" : "，等待校验"}
                      </small>
                    )}
                    {issue && <p className="caution">{issue}</p>}
                  </div>
                )}
                <button
                  disabled={
                    busy ||
                    !!issue ||
                    (!target && (!hw?.windows || !!st?.runtime)) ||
                    (dialog?.startsWith("krea") && !testing)
                  }
                  className="primary"
                  onClick={() =>
                    start({
                      action: "install",
                      key: dialog,
                      withModel: optional && withModel ? key : undefined,
                      experimental: testing,
                    })
                  }
                >
                  <CloudDownload />
                  {target?.ready
                    ? "重新校验"
                    : !target && st?.runtime
                      ? "已安装"
                      : !target && !hw?.windows
                        ? "仅支持 Windows x64"
                        : estimate?.resume || extraPlan?.resume
                          ? downloadBytes
                            ? "继续下载"
                            : "继续校验"
                          : optional && withModel
                            ? "确认下载 · " + fmt(downloadBytes)
                            : "确认下载"}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {warn && (
        <div className="toast" role="status">
          {warn}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

function ModelImport({resources,close,refresh,openFolder}:{resources?:Resources;close:()=>void;refresh:()=>Promise<void>;openFolder:()=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const [path,setPath]=useState(resources?.external||"");
  const [file,choose]=useState<File>();
  const [busy,wait]=useState(false);
  const [note,tell]=useState("");
  useEffect(()=>{ modal.current?.showModal() },[]);
  async function run(action:()=>Promise<void>) {
    wait(true);tell("");
    try { await action(); await refresh(); close() }
    catch(e) { tell(String(e)) }
    finally { wait(false) }
  }
  async function copy(f:File) {
    async function post(url:string,body:Blob,headers:Record<string,string>){
      const r=await fetch("/"+url,{method:"POST",headers:{"X-Mica":token,...headers},body});
      const data=await r.json();
      if(!r.ok) throw Error(data.error);
      return data;
    }
    if(!f.name.toLowerCase().endsWith(".safetensors")||f.size<10) throw Error("请选择完整的 .safetensors 底模");
    const n=Number(new DataView(await f.slice(0,8).arrayBuffer()).getBigUint64(0,true));
    if(n>16777216||n+8>=f.size) throw Error("文件头过大或文件不完整");
    const {kind,reason}=await post("checkpoint-inspect",f.slice(0,n+8),{"X-Size":String(f.size)});
    if(reason) throw Error(kind+" · "+reason);
    if(kind!=="SDXL"&&!window.confirm("架构待确认。仅在来源可信且确认是 SDXL 整合底模时继续。仍要复制吗？")) throw Error("已取消导入");
    await post("checkpoint-import",f,{"X-File":encodeURIComponent(f.name),"X-Confirmed":"1"});
  }
  return <dialog className="importModel" ref={modal} onCancel={e=>{if(busy)e.preventDefault()}} onClose={close}>
    <fieldset disabled={busy}>
      <header><strong>添加模型</strong><button onClick={close}>关闭</button></header>
      <p>光辉工作流支持含双文本编码器和 VAE 的 SDXL 整合底模。仅添加可信文件，文件头识别无法保证出图。LoRA 请到创作页的 LoRA 库导入。</p>
      <label onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();e.stopPropagation();if(!busy)choose(e.dataTransfer.files[0])}}>
        {file?file.name+" · "+gib(file.size):"点击选择或拖入 .safetensors 文件"}
        <input hidden type="file" accept=".safetensors" onChange={e=>choose(e.target.files?.[0])}/>
      </label>
      <button disabled={!file} onClick={()=>file&&run(()=>copy(file))}>检查并复制到模型库</button>
      <button onClick={openFolder}>打开默认目录</button>
      <h3>连接已有目录</h3>
      <p>直接读取这一层文件，默认目录同名文件优先。断开会保留原文件。</p>
      <input aria-label="模型目录" placeholder="输入本机文件夹的完整路径" value={path} onChange={e=>setPath(e.target.value)}/>
      <button disabled={!path.trim()} onClick={()=>run(()=>call("checkpoint-directory",{path:path.trim()}))}>连接并刷新</button>
      {resources?.external&&<button onClick={()=>run(()=>call("checkpoint-directory",{path:""}))}>断开目录</button>}
      {Object.entries(resources?.checkInfo||{}).map(([name,i])=>i.reason&&<p key={name}>{name} · {i.reason}</p>)}
      <p role="status">{busy?"正在检查或导入，请稍候…":note}</p>
    </fieldset>
  </dialog>
}

function StudioWindow({title,close,children}:{title:string;close:()=>void;children:React.ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{ref.current?.showModal()},[]);
  return <dialog className="rackDialog mixWindow" ref={ref} onClose={close}>
    <div className="rackHead"><strong>{title}</strong><button onClick={close}>关闭</button></div>
    {children}
  </dialog>
}
