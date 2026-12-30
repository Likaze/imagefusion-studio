import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  Dices,
  Download,
  Image as ImageIcon,
  Layers,
  PenLine,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Workflow,
  X,
} from "lucide-react";
import type { Layer } from "./recipe";

export type Engine = "anime" | "fast" | "detail" | "krea";
export type Tuning = {
  match?: number;
  expand?: boolean;
  steps?: number;
  cfg?: number;
  sampler?: string;
  scheduler?: string;
  color?: string;
  filter?: string;
};
type Params = Required<Tuning>;
export type FlowDraft = {
  areas?: import("./Regions").Area[];
  guide?: import("./Guidance").Guide;
  key: Engine;
  title: string;
  compact: boolean;
  shape: number[];
  scale: number;
  prompt: string;
  negative: string;
  denoise: number;
  layers: Layer[];
  seed?: number;
  tuning: Tuning;
  masked: boolean;
  refine: boolean;
  inputSize?: number[];
  styleCount?: number;
  alpha: boolean;
  images: Blob[];
  batch: boolean;
};
type Edge = [string, number];
type Node = {
  class_type: string;
  inputs: Record<string, number | string | boolean | Edge>;
};
type Graph = Record<string, Node>;
type API = (path: string, data: unknown) => Promise<Response>;

const names: Record<string, string> = {
  dpmpp_2m: "DPM++ 2M",
  euler: "Euler",
  er_sde: "ER SDE",
  beta: "Beta",
  euler_ancestral: "Euler a",
  normal: "Normal",
  karras: "Karras",
  simple: "Simple",
  lab: "贴近原色 · LAB",
  wavelet: "保留细节 · Wavelet",
  adain: "整体色调 · AdaIN",
  none: "不校色",
  lanczos: "锐利 · Lanczos",
  bicubic: "柔和 · Bicubic",
  area: "平滑 · Area",
};
export function defaults(key: Engine, size: number, refine = false): Params {
  return {
    expand: false,
    steps: refine ? 4 : key === "krea" ? 8 : size === 512 ? 12 : 24,
    match: 0.7,
    cfg: key === "krea" ? 1 : 5.5,
    sampler: key === "krea" ? "euler" : "dpmpp_2m",
    scheduler: key === "krea" ? "simple" : "karras",
    filter: "lanczos",
    color: "lab",
  };
}
function roll() {
  const v = crypto.getRandomValues(new Uint32Array(2));
  return (v[0] % 2048) * 2 ** 32 + v[1];
}
function save(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export function ModeChoice({
  pro,
  busy,
  change,
}: {
  pro: boolean;
  busy: boolean;
  change: (pro: boolean) => void;
}) {
  return (
    <section className="modeChoice" aria-label="界面模式">
      <h3>界面模式</h3>
      <div role="group" aria-label="选择界面模式">
        {[false, true].map((p) => (
          <button
            key={String(p)}
            aria-pressed={pro === p}
            disabled={busy}
            onClick={() => {
              if (p !== pro) change(p);
            }}
          >
            {p ? <SlidersHorizontal /> : <PenLine />}
            {p ? "专业版" : "普通版"}
            {pro === p && <Check />}
          </button>
        ))}
      </div>
      <p>
        {pro
          ? "节点画布 · 拖动排布、缩放和调参。"
          : "经典布局 · 完整调参和工作流导出。"}
      </p>
      <small>切换保留当前设置和选区。下次启动沿用此模式。</small>
    </section>
  );
}

function Range({
  title,
  value,
  min,
  max,
  step = 1,
  change,
}: {
  title: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  change: (n: number) => void;
}) {
  return (
    <label className="flowRange">
      <span>
        {title}
        <output>
          {step === 1
            ? value
            : step === 0.05
              ? Math.round(value * 100) + "%"
              : value.toFixed(1)}
        </output>
      </span>
      <input
        type="range"
        aria-label={title}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => change(e.currentTarget.valueAsNumber)}
      />
    </label>
  );
}
function Select({
  title,
  value,
  items,
  change,
}: {
  title: string;
  value: string;
  items: string[];
  change: (v: string) => void;
}) {
  return (
    <label className="flowSelect">
      {title}
      <select
        aria-label={title}
        value={value}
        onChange={(e) => change(e.target.value)}
      >
        {items.map((i) => (
          <option key={i} value={i}>
            {names[i]}
          </option>
        ))}
      </select>
    </label>
  );
}

const stageOf: Record<string, number> = {
  CheckpointLoaderSimple: 0,
  UNETLoader: 0,
  CLIPLoader: 0,
  VAELoader: 0,
  LoraLoader: 0,
  LoraLoaderModelOnly: 0,
  UpscaleModelLoader: 0,
  ControlNetLoader: 0,
  IPAdapterModelLoader: 0,
  CLIPVisionLoader: 0,
  ControlNetApplyAdvanced: 2,
  Canny: 2,
  IPAdapterAdvanced: 2,
  ConditioningSetAreaPercentage: 1,
  ConditioningCombine: 1,
  TextGenerateV2: 1,
  CLIPTextEncode: 1,
  TextEncodeQwenImageEditPlus: 1,
  FluxKontextMultiReferenceLatentMethod: 1,
  ModelSamplingFlux: 0,
  ConditioningZeroOut: 1,
  EmptyLatentImage: 2,
  LoadImage: 2,
  LoadImageMask: 2,
  SetLatentNoiseMask: 2,
  VAEEncode: 2,
  VAEEncodeTiled: 2,
  SeedVR2Preprocess: 2,
  SeedVR2Conditioning: 2,
  KSampler: 3,
  LatentCrop: 3,
  LatentComposite: 3,
  ColorTransfer: 4,
  ImageUpscaleWithModel: 3,
  VAEDecodeTiled: 4,
  VAEDecode: 4,
  ImageCompositeMasked: 4,
  SeedVR2PostProcessing: 4,
  JoinImageWithAlpha: 4,
  SaveImage: 4,
};
function wires(n: Node) {
  return Object.entries(n.inputs).filter((pair): pair is [string, Edge] =>
    Array.isArray(pair[1]),
  );
}
function showInput(source: string) {
  const node = document.getElementById("flow-node-" + source);
  if (!node) return;
  for (
    let step = node.closest("details");
    step;
    step = step.parentElement?.closest("details") ?? null
  ) {
    step.open = true;
  }
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: "nearest" });
}
type NodeEntries = [string, Node][];
function tiles(nodes: NodeEntries) {
  // Every native quadrant starts with its own crop and ends in a composite.
  const parts: NodeEntries[] = [];
  for (const entry of nodes) {
    if (entry[1].class_type === "LatentCrop" || !parts.length) parts.push([]);
    parts[parts.length - 1].push(entry);
  }
  return parts;
}
function NodeInputs({ nodes, graph }: { nodes: NodeEntries; graph: Graph }) {
  return (
    <div className="flowNodes">
      {nodes.map(([id, n]) => (
        <div key={id} id={"flow-node-" + id} tabIndex={-1}>
          <strong>
            #{id}　{n.class_type}
          </strong>
          {wires(n).map(([name, [src, port]]) => (
            <button
              className="flowWire"
              key={name}
              title={"查看来源 · " + graph[src].class_type}
              aria-label={"查看 " + name + " 来源节点 " + src}
              onClick={() => showInput(src)}
              type="button"
            >
              <span>
                #{src} · 输出 {port}
              </span>
              <ArrowRight />
              {name}
            </button>
          ))}
          {Object.entries(n.inputs)
            .filter(([, v]) => !Array.isArray(v))
            .map(([k, v]) => (
              <small key={k}>
                {k}　{String(v) || "—"}
              </small>
            ))}
        </div>
      ))}
    </div>
  );
}
function GraphSummary({
  data,
  graph,
  p,
}: {
  data: FlowDraft;
  graph: Graph;
  p: Params;
}) {
  const all = Object.entries(graph);
  const links = all.reduce((sum, [, n]) => sum + wires(n).length, 0);
  const create = data.key === "anime" || data.key === "krea",
    fast = data.key === "fast";
  const dims = create
    ? data.shape
    : data.inputSize!.map((n) => Math.round(n * data.scale));
  const input = data.inputSize
    ? data.masked
      ? "参考图与选区"
      : "参考图"
    : "空白画布";
  const sampler = all.find(([, n]) => n.class_type === "KSampler")?.[1].inputs;
  const model =
    data.title +
    (data.layers.length ? " · " + data.layers.length + " 个 LoRA" : "");
  const groups = [
    { name: "加载模型", note: model, icon: Layers },
    {
      name: "理解画面描述",
      note: data.key === "krea" ? "正向提示词 · 条件置零" : "正向与负向提示词",
      icon: PenLine,
    },
    {
      name: data.styleCount ? (data.key==="anime" ? "IP-Adapter" : "画风参考图") : input,
      note:
        (data.styleCount ? data.styleCount + " / 6" : (data.inputSize || data.shape).join(" × ")) +
        (data.masked ? " · 仅重绘选区" : ""),
      icon: ImageIcon,
    },
    {
      name: data.refine
        ? "分块精修"
        : fast
          ? "保真放大"
          : data.key === "detail"
            ? "细节增强"
            : "采样生成",
      note: data.refine
        ? "4 块 · 每块 " + sampler?.steps + " 步 · 重叠 128 px"
        : create
          ? String(sampler?.steps) +
            " 步 · " +
            names[String(sampler?.sampler_name)]
          : data.scale +
            "× · " +
            (fast
              ? data.scale === 4
                ? "原生倍率"
                : names[p.filter]
              : names[p.color]),
      icon: Sparkles,
    },
    {
      name:
        data.refine && p.match > 0
          ? "匹配原图配色并保存"
          : data.masked
            ? "合成并保存"
            : "保存图片",
      note: dims.join(" × ") + " · PNG",
      icon: Download,
    },
  ];
  return (
    <section className="flowMap" aria-label="工作流预览">
      <div className="flowTitle">
        <strong>处理流程</strong>
        <small>
          {all.length} 个节点 · {links} 条连接
        </small>
      </div>
      {groups.map(({ name, note, icon: Icon }, index) => {
        const nodes = all.filter(([id, n]) => {
          if (n.class_type === "ImageScale")
            return (
              (data.key === "detail" &&
              n.inputs.image instanceof Array &&
              graph[n.inputs.image[0]].class_type === "SeedVR2PostProcessing"
                ? 4
                : fast
                  ? 4
                  : 2) === index
            );
          return (stageOf[n.class_type] ?? 4) === index;
        });
        if (!nodes.length) return null;
        return (
          <details className="flowGroup" key={index}>
            <summary>
              <span>
                <Icon />
              </span>
              <div>
                <b>{name}</b>
                <small>{note}</small>
              </div>
              <ChevronDown />
            </summary>
            {data.refine && index === 3 ? (
              <div className="tileSteps">
                {tiles(nodes).map((part, i) => (
                  <details key={i} className="flowTile">
                    <summary>
                      <b>{["左上", "右上", "左下", "右下"][i]}</b>
                      <small>
                        {part[0][1].inputs.width} × {part[0][1].inputs.height}
                      </small>
                      <ChevronDown />
                    </summary>
                    <NodeInputs nodes={part} graph={graph} />
                  </details>
                ))}
              </div>
            ) : (
              <NodeInputs nodes={nodes} graph={graph} />
            )}
          </details>
        );
      })}
      <small>展开查看参数，点连接可跳到来源节点。</small>
    </section>
  );
}

export function WorkflowDialog({
  data,
  api,
  stage,
  close,
  apply,
}: {
  data: FlowDraft;
  api: API;
  stage: (b: Blob) => Promise<string>;
  close: () => void;
  apply: (options: Tuning, seed: number | undefined) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [changes, setChanges] = useState<Tuning>(data.tuning);
  const [seed, pin] = useState(data.seed);
  const [example] = useState(roll);
  const [response, setResponse] = useState<{
    key: string;
    graph?: Graph;
    error?: string;
  }>();
  const [saving, busy] = useState(false),
    [message, msg] = useState("");
  const preset = defaults(data.key, data.shape[0]===data.shape[1] ? data.shape[0] : 0, data.refine);
  const p = { ...preset, ...changes };
  const { images, batch, title, ...rest } = data;
  const anime = data.key === "anime",
    fast = data.key === "fast",
    krea = data.key === "krea";
  const missingText = (anime || krea) && !data.prompt.trim();
  const request = JSON.stringify({
    ...rest,
    tuning: changes,
    seed: seed ?? example,
  });
  const ready = response?.key === request;
  const current = ready ? response.graph : undefined;
  function tune<K extends keyof Tuning>(key: K, value: Params[K]) {
    const next = { ...changes, [key]: value };
    if (value === preset[key]) delete next[key];
    setChanges(next);
    msg("");
  }
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      api("workflow", JSON.parse(request))
        .then((r) => r.json())
        .then((graph) => {
          if (active) setResponse({ key: request, graph });
        })
        .catch((e) => {
          if (active) setResponse({ key: request, error: e.message });
        });
    }, 85);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [request, api]);
  async function download() {
    if (!current || saving || missingText) return;
    busy(true);
    msg("");
    const staged: string[] = [];
    try {
      if (!images.length) {
        save(
          new Blob([JSON.stringify(current, null, 2)], {
            type: "application/json",
          }),
          "ImageFusion-" + data.key + "-API.json",
        );
      } else {
        for (const img of images) staged.push(await stage(img));
        const response = await api("workflow-bundle", {
          ...JSON.parse(request),
          staged,
        });
        save(
          await response.blob(),
          "ImageFusion-" + data.key + "-workflow.zip",
        );
      }
      msg("已提交给浏览器下载");
    } catch (e) {
      msg(e instanceof Error ? e.message : "导出未完成");
    } finally {
      if (staged.length) await api("unstage", { ids: staged }).catch(() => {});
      busy(false);
    }
  }
  const promptWarning = missingText ? "先填画面描述即可导出。" : "";
  const hint = images.length
    ? (batch ? "仅导出当前图片。" : "") +
      "ZIP 含 API 工作流" +
      (anime || krea ? "、提示词" : "") +
      (data.styleCount ? "、" + data.styleCount + " 张参考图" : "、输入图") +
      (data.masked ? "和选区" : "") +
      "，不含模型。"
    : "导出 ComfyUI API JSON，含提示词，不含模型。";
  return (
    <dialog
      ref={ref}
      className="flowWindow"
      aria-label="工作流"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <div className="flowHeading">
        <span className="flowIcon">
          <Workflow />
        </span>
        <div>
          <h2>工作流</h2>
          <small>
            {title} ·{" "}
            {anime || krea
              ? data.refine
                ? "分块精修"
                : data.masked
                  ? "局部重绘"
                  : data.styleCount ? (anime ? "IP-Adapter" : "画风参考") : data.inputSize
                    ? "图生图"
                    : "文生图"
              : "画质增强"}
          </small>
        </div>
        <button
          type="button"
          aria-label="关闭工作流"
          onClick={close}
          disabled={saving}
        >
          <X />
        </button>
      </div>
      <div className="flowBody">
        {response?.graph ? (
          <GraphSummary
            key={data.key}
            graph={response.graph}
            data={data}
            p={p}
          />
        ) : (
          <div className="flowMap">
            <p>{response?.error || "正在读取工作流…"}</p>
          </div>
        )}
        <fieldset className="flowKnobs" disabled={saving}>
          <div className="flowTitle">
            <strong>{anime || krea ? "采样设置" : "增强设置"}</strong>
            <button
              className="tiny"
              onClick={() => {
                setChanges({});
                pin(undefined);
                msg("");
              }}
            >
              <RotateCcw />
              恢复默认
            </button>
          </div>
          {(anime || krea) && (
            <Range
              title={data.refine ? "每块采样步数" : "采样步数"}
              min={krea ? 1 : 4}
              max={krea ? Math.max(40,p.steps) : data.refine ? 12 : 40}
              value={p.steps}
              change={(v) => tune("steps", v)}
            />
          )}
          {anime && (
            <>
              <Range
                title="引导强度 CFG"
                min={1}
                max={12}
                step={0.1}
                value={p.cfg}
                change={(v) => tune("cfg", v)}
              />
              <div className="flowTwo">
                <Select
                  title="采样器"
                  value={p.sampler}
                  items={["dpmpp_2m", "euler", "euler_ancestral"]}
                  change={(v) => tune("sampler", v)}
                />
                <Select
                  title="调度器"
                  value={p.scheduler}
                  items={["karras", "normal", "simple"]}
                  change={(v) => tune("scheduler", v)}
                />
              </div>
            </>
          )}
          {data.refine && (
            <>
              <Range
                title="原图配色"
                value={p.match}
                min={0}
                max={1}
                step={0.05}
                change={(v) => tune("match", v)}
              />
              <p className="flowHint">
                0% 关闭校色。四块共用提示词，依次使用相邻的种子。
              </p>
            </>
          )}
          {krea && (
            <>
              <div className="flowTwo">
                <Select title="采样器" value={p.sampler}
                  items={["euler","er_sde","euler_ancestral","dpmpp_2m"]}
                  change={v=>tune("sampler",v)} />
                <Select title="调度器" value={p.scheduler}
                  items={["simple","normal","karras","beta"]}
                  change={v=>tune("scheduler",v)} />
              </div>
              <p className="flowHint">Turbo 默认 8 步、Euler、Simple，CFG 1。</p>
            </>
          )}
          {fast &&
            (data.scale === 4 ? (
              <p className="flowHint">
                4× 直接输出模型结果，无需二次缩放。
              </p>
            ) : (
              <>
                <Select
                  title="缩放算法"
                  value={p.filter}
                  items={["lanczos", "bicubic", "area"]}
                  change={(v) => tune("filter", v)}
                />
                <p className="flowHint">
                  先用模型放大 4 倍，再按所选算法调整到目标尺寸。
                </p>
              </>
            ))}
          {data.key === "detail" && (
            <>
              <Select
                title="色彩校正"
                value={p.color}
                items={["lab", "wavelet", "adain", "none"]}
                change={(v) => tune("color", v)}
              />
              <p className="flowHint">
                SeedVR2 生成细节后匹配原图颜色。批量时设置用于整批。
              </p>
            </>
          )}
          {!fast && (
            <div className="flowSeed">
              <label htmlFor="workflow-seed">
                随机种子
                <button
                  type="button"
                  className="tiny"
                  onClick={() => pin(undefined)}
                >
                  恢复随机
                </button>
              </label>
              <div>
                <input
                  id="workflow-seed"
                  className="field"
                  inputMode="numeric"
                  value={seed ?? ""}
                  placeholder="每次随机"
                  onChange={(e) => {
                    const v = e.target.value;
                    if (!v) pin(undefined);
                    else if (/^\d{1,16}$/.test(v) && Number.isSafeInteger(+v))
                      pin(+v);
                  }}
                />
                <button
                  title="固定当前预览种子，或换一个种子"
                  aria-label="换一个固定种子"
                  className="bordered"
                  onClick={() => pin(seed === undefined ? example : roll())}
                >
                  <Dices />
                </button>
              </div>
              <small>
                {seed === undefined
                  ? "导出使用预览种子，点击骰子固定。"
                  : batch
                    ? "整批使用同一种子。"
                    : "固定种子便于对比参数变化。"}
              </small>
            </div>
          )}
          {data.compact && (
            <small className="profileHint">轻量模式保持开启</small>
          )}
        </fieldset>
      </div>
      <div className="flowFooter">
        <small role="status">
          {message || response?.error || promptWarning || hint}
        </small>
        <div>
          <button
            className="bordered"
            onClick={download}
            disabled={!current || saving || missingText}
          >
            <Download />
            {saving ? "正在导出" : "导出工作流"}
          </button>
          <button
            className="primary"
            disabled={!current || saving}
            onClick={() => apply(changes, seed)}
          >
            应用设置
          </button>
        </div>
      </div>
    </dialog>
  );
}
