import { useState, useRef, useEffect } from "react";
import { Bookmark, Check, ChevronDown, Trash2, X } from "lucide-react";
import type { Layer } from "./recipe";
import { styles, compose } from "./styles";
import { defaults, type Tuning } from "./Workflow";

export type Recipe = {
  areas?: import("./Regions").Area[];
  guide?: import("./Guidance").Guide;
  key: "anime" | "krea";
  draft: string;
  style: number;
  lighting: boolean;
  negative: string;
  layers: Layer[];
  shape: number[];
  seed?: number;
  denoise: number;
  refine: boolean;
  tuning: Tuning;
};
type Item = { id: string; name: string; recipe: Recipe };
type Props = {
  current: Recipe;
  reference?: { w: number; h: number };
  masked: boolean;
  files: string[];
  call: (path: string, data?: unknown) => Promise<any>;
  apply: (recipe: Recipe) => void;
  close: () => void;
};
function engine(r: Recipe) {
  if (r.guide?.checkpoint) return r.guide.checkpoint;
  return r.key === "krea"
    ? "Krea 2 Turbo"
    : r.refine
      ? "光辉 · 分块精修"
      : "光辉 XL";
}
function styleLabel(r: Recipe) {
  const style = styles[r.style];
  return style ? style.name + (r.lighting ? " · 仅光影" : "") : "自定义";
}
function badge(r: Recipe) {
  const colors = styles[r.style]?.colors;
  return (
    <span className="recipeBadge" aria-hidden="true">
      {colors ? (
        colors.map((c, i) => <i key={i} style={{ background: c }} />)
      ) : (
        <Bookmark />
      )}
    </span>
  );
}
function conflict(r: Recipe, p: Props) {
  if (r.guide?.styleRef && (!p.reference || p.masked))
    return "画风参考需要参考图，请先导入图片并取消选区。";
  if ((r.guide?.control || r.guide?.adapter) && !p.reference)
    return "请先导入参考图";
  if (p.masked && (r.refine || r.shape.join() !== p.current.shape.join()))
    return "此配方会改变当前选区。请先取消选区再使用。";
  if (r.refine && (p.reference?.w !== 512 || p.reference.h !== 512))
    return "这套配方用于分块精修，请先导入 512×512 的试画。";
  if (compose(r.draft, r.style, r.lighting, r.key === "krea").length > 2400)
    return "画面描述加画风超过 2400 字。请缩短描述。";
  return "";
}
export function Presets(p: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [items, setItems] = useState<Item[]>([]),
    [id, select] = useState(""),
    [query, find] = useState("");
  const [pending, setPending] = useState(true),
    [remove, confirm] = useState(false),
    [name, edit] = useState("");
  const [message, msg] = useState(""),
    [error, warn] = useState(""),
    [keep, setKeep] = useState(false);
  const current = p.current;
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    let active = true;
    p.call("presets")
      .then((result: Item[]) => {
        if (active) setItems(result);
      })
      .catch((e) => {
        if (active) warn(e.message);
      })
      .finally(() => {
        if (active) setPending(false);
      });
    return () => {
      active = false;
      el.close();
    };
  }, [p.call]);
  const list = items.filter((it) =>
    [
      it.name,
      styleLabel(it.recipe),
      engine(it.recipe),
      it.recipe.draft,
      ...it.recipe.layers.map((x) => x.file),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const selected = list.find((it) => it.id === id) || list[0];
  const r = selected?.recipe;
  const active = r && { ...r, draft: keep ? current.draft : r.draft };
  const missing = r?.layers.filter((l) => !p.files.includes(l.file)) || [];
  const problem = active ? conflict(active, p) : "";
  const cfg = r
    ? { ...defaults(r.key, r.shape[0], r.refine), ...r.tuning }
    : null;
  function choose(key: string) {
    select(key);
    confirm(false);
    setKeep(false);
    warn("");
    msg("");
  }
  async function save() {
    if (pending || !name.trim()) return;
    setPending(true);
    warn("");
    msg("");
    try {
      const saved: Item = await p.call("save-preset", {
        name: name.trim(),
        recipe: current,
      });
      setItems([saved, ...items]);
      find("");
      choose(saved.id);
      edit("");
      msg("已保存在本机");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  const upload = useRef<HTMLInputElement>(null);
  async function importPack(f: File) {
    setPending(true);
    warn("");
    msg("");
    try {
      if (f.size > 524288) throw Error("工作流包超过 512 KiB");
      const incoming: Item[] = await p.call(
        "import-workflows",
        JSON.parse(await f.text()),
      );
      setItems((old) => [...incoming, ...old]);
      find("");
      choose(incoming[0].id);
      msg("已导入，核对后再套用配方");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  function download() {
    if (!selected) return;
    const payload = {
      format: "imagefusion.workflows/1",
      workflows: [{ name: selected.name, recipe: selected.recipe }],
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(payload, null, 2)], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "ImageFusion.workflow.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function discard() {
    if (!selected || pending || !remove) return;
    setPending(true);
    warn("");
    msg("");
    try {
      await p.call("remove-preset", { id: selected.id, name: selected.name });
      setItems(items.filter((it) => it.id !== selected.id));
      choose("");
      msg("已移除配方，作品仍在本机");
    } catch (e) {
      warn((e as Error).message);
    } finally {
      setPending(false);
    }
  }
  return (
    <dialog
      className="recipeBook"
      aria-label="我的配方"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!pending) p.close();
      }}
    >
      <div className="paneltitle">
        <h2>我的配方</h2>
        <small>{items.length} 套</small>
        <button aria-label="关闭配方" onClick={p.close} disabled={pending}>
          <X />
        </button>
      </div>
      <div className="maintRow">
        <input
          type="file"
          hidden
          accept=".json"
          ref={upload}
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importPack(f);
            e.target.value = "";
          }}
        />
        <button
          className="tiny"
          disabled={pending}
          onClick={() => upload.current?.click()}
        >
          导入工作流
        </button>
        <button
          className="tiny"
          disabled={pending || !selected}
          onClick={download}
        >
          导出工作流
        </button>
        <small>JSON · 含所选配方的提示词及模型文件名</small>
      </div>
      <div className="recipeSave">
        <div>
          <b>当前设置</b>
          <small>
            {engine(current)} · {styleLabel(current)} ·{" "}
            {current.shape.join(" × ")}
            {current.layers.length
              ? " · " + current.layers.length + " 个 LoRA"
              : ""}
          </small>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <input
            className="field"
            maxLength={40}
            placeholder="给这套设置起个名字"
            aria-label="配方名称"
            value={name}
            disabled={pending}
            onChange={(e) => {
              edit(e.target.value);
              warn("");
              msg("");
            }}
          />
          <button className="bordered" disabled={!name.trim() || pending}>
            <Bookmark />
            保存当前
          </button>
        </form>
        <small role="status" className={error ? "bookError" : ""}>
          {error ||
            message ||
            "保存提示词、画风、LoRA 和参数。参考图和选区不写入配方。"}
        </small>
      </div>
      {items.length === 0 ? (
        <div className="recipeEmpty">
          {pending ? "正在读取配方…" : "调好一张图后，把喜欢的设置留在这里。"}
        </div>
      ) : (
        <div className="recipeGrid">
          <div className="recipeList">
            {items.length > 4 && (
              <input
                className="field"
                type="search"
                placeholder="搜索名称、描述或 LoRA"
                aria-label="搜索配方"
                value={query}
                onChange={(e) => {
                  find(e.target.value);
                  choose("");
                }}
              />
            )}
            <div>
              {list.map((it) => (
                <button
                  key={it.id}
                  onClick={() => choose(it.id)}
                  aria-pressed={it === selected}
                  disabled={pending}
                >
                  {badge(it.recipe)}
                  <span>
                    <b data-raw="true">{it.name}</b>
                    <small>
                      {engine(it.recipe)} · {styleLabel(it.recipe)}
                    </small>
                  </span>
                </button>
              ))}
              {!selected && <small>没有匹配的配方</small>}
            </div>
          </div>
          {selected && active && cfg && (
            <div className="recipeDetails">
              <div className="recipeName">
                <h3>{selected.name}</h3>
                <button
                  aria-label="移除配方"
                  title="移除配方"
                  onClick={() => confirm(true)}
                  disabled={pending}
                >
                  <Trash2 />
                </button>
              </div>
              {remove ? (
                <div className="recipeRemove">
                  <p>移除这套配方？作品和模型会保留。</p>
                  <div className="row">
                    <button
                      className="tiny"
                      onClick={() => confirm(false)}
                      disabled={pending}
                    >
                      取消
                    </button>
                    <button
                      className="bordered"
                      disabled={pending}
                      onClick={discard}
                    >
                      确认移除
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <small>
                    {engine(r)} · {r.shape.join(" × ")} ·{" "}
                    {r.refine ? "每块 " : ""}
                    {cfg.steps} 步
                  </small>
                  <p className="recipeText">
                    {compose(
                      active.draft,
                      r.style,
                      r.lighting,
                      r.key === "krea",
                    ) || "未保存画面描述"}
                  </p>
                  {r.layers.map((l) => (
                    <div className="recipeLayer" key={l.file}>
                      <small>{l.role}</small>
                      <span title={l.file}>{l.file.split(/[\\/]/).pop()}</span>
                      <b>{l.strength.toFixed(2)}</b>
                    </div>
                  ))}
                  <details>
                    <summary>
                      <ChevronDown />
                      查看参数
                    </summary>
                    <small>
                      种子　{r.seed ?? "每次随机"}
                      <br />
                      CFG　{cfg.cfg} · {cfg.sampler} · {cfg.scheduler}
                      {r.key === "anime" && (
                        <>
                          <br />
                          有参考图时重绘　{Math.round(r.denoise * 100)}%
                        </>
                      )}
                      {r.refine && (
                        <>
                          <br />
                          原图配色　{Math.round(cfg.match * 100)}%
                        </>
                      )}
                      {r.key === "anime" && r.negative && (
                        <>
                          <br />
                          负面词　{r.negative}
                        </>
                      )}
                    </small>
                  </details>
                  {current.draft.trim() && r.draft !== current.draft && (
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={keep}
                        onChange={(e) => setKeep(e.target.checked)}
                      />
                      保留当前画面描述
                    </label>
                  )}
                  {missing.length > 0 && (
                    <p className="bookError">
                      未找到 {missing.map((l) => l.file).join("、")}。请放回本地
                      LoRA 目录或跳过。
                    </p>
                  )}
                  {problem && <p className="bookError">{problem}</p>}
                  {!problem && r.key === "krea" && (
                    <small>套用后仍需手动启用实验模型。</small>
                  )}
                  <button
                    className="primary"
                    disabled={pending || !!problem}
                    onClick={() =>
                      p.apply({
                        ...active,
                        layers: r.layers.filter((l) =>
                          p.files.includes(l.file),
                        ),
                      })
                    }
                  >
                    <Check />
                    {missing.length ? "跳过缺失项并套用" : "套用配方"}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </dialog>
  );
}
