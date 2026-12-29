import { pngBytes } from "./imageSize";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  ImagePlus,
  RefreshCw,
  Search,
  Crop,
  X,
} from "lucide-react";
import { RegionPicker } from "./Region";
import type { Region } from "./insight";
import { styles, axes, compose } from "./styles";
import {
  suggested,
  inspect,
  raster,
  metadata,
  infer,
  Tag,
  Evidence,
} from "./insight";
import {
  type Layer,
  type LibraryHints,
  roles as commonRoles,
  weights,
  match,
  description,
  compatible,
  propose,
  withTriggers,
} from "./recipe";
export type { Layer, LibraryHints } from "./recipe";
function space(bytes: number) {
  return bytes >= 1e9
    ? (bytes / 1e9).toFixed(2) + " GB"
    : (bytes / 1e6).toFixed(1) + " MB";
}

export function Mixer({
  sizes,
  files,
  info,
  draft,
  insert,
  layers,
  change,
  look,
  open,
  reload,
  krea,
}: {
  sizes: Record<string, number>;
  files: string[];
  info: LibraryHints;
  draft: string;
  insert: (s: string) => void;
  layers: Layer[];
  change: (l: Layer[]) => void;
  look: number;
  open: () => void;
  reload: () => void;
  krea: boolean;
}) {
  const [q, search] = useState("");
  const roles = krea ? [...commonRoles, "叠加 4", "叠加 5"] : commonRoles;
  const filtered = files.filter((x) =>
    description(x, info).toLowerCase().includes(q.trim().toLowerCase()),
  );
  const selectedWords = new Set(
    draft.split(/[,，]/).map((x) => x.trim().toLowerCase()),
  );
  const matches = filtered
    .filter((x) => compatible(x, info, krea) && match(x, info, look))
    .slice(0, 3);
  function set(i: number, file: string, v?: number) {
    const a = layers.filter((x) => x.role !== roles[i]);
    if (file) a.push({ role: roles[i], file, strength: v ?? weights[i] ?? 0.5 });
    change(a.sort((x, y) => roles.indexOf(x.role) - roles.indexOf(y.role)));
  }
  return (
    <>
      <label>
        LoRA 混合 <button onClick={open}>打开目录</button>
        <button title="刷新 LoRA" onClick={reload}>
          <RefreshCw />
        </button>
      </label>
      <p>
        仅选择适配 {krea ? "Krea 2 Turbo" : "光辉"}{" "}
        的文件。权重是起点，可单独调整。
      </p>
      {!!files.length && (
        <small className="librarySize">
          本地 {files.length} 个 · 磁盘占用{" "}
          {space(Object.values(sizes).reduce((a, b) => a + b, 0))}
          {!!layers.length && <> · 已选 {layers.length} 个</>}
        </small>
      )}
      {files.length > 5 && (
        <input
          className="field"
          placeholder="搜索本地 LoRA"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {matches.length > 0 && (
        <p className="suggest">★ 名称或标签符合所选画风，使用前请核对兼容性</p>
      )}
      {(files.length > 0 || layers.length > 0) &&
        roles.map((r, i) => {
          const active = layers.find((l) => l.role === r);
          const note = active ? info[active.file] : undefined;
          const list = [
            ...new Set([
              ...(active ? [active.file] : []),
              ...matches,
              ...filtered,
            ]),
          ];
          return (
            <div key={r} className="loraMix">
              <label>
                {r} {active && <span>{active.strength.toFixed(2)}</span>}
              </label>
              <select
                aria-label={r + " LoRA"}
                value={active?.file || ""}
                onChange={(e) => set(i, e.target.value)}
              >
                <option value="">不叠加</option>
                {list.map((x) => (
                  <option
                    key={x}
                    value={x}
                    disabled={layers.some((l) => l.role !== r && l.file === x)}
                  >
                    {!files.includes(x)
                      ? "缺失 · "
                      : matches.includes(x)
                        ? "★ "
                        : ""}
                    {info[x]?.title ? info[x].title + " · " + x : x}
                    {sizes[x] ? " · " + space(sizes[x]) : ""}
                  </option>
                ))}
              </select>
              {active && !compatible(active.file, info, krea) && (
                <p className="caution">可能与当前模型不兼容，请核对底模。</p>
              )}
              {note && (
                <div className="words">
                  {(note.title || note.base) && (
                    <small>
                      {[note.title, note.base].filter(Boolean).join(" · ")}
                    </small>
                  )}
                  {note.effect && <small>{note.effect}</small>}
                  {note.words.length > 0 && (
                    <div className="taglist">
                      {note.words.map((w) => {
                        const used = selectedWords.has(w.toLowerCase());
                        return (
                          <button
                            key={w}
                            className="tiny"
                            disabled={used}
                            onClick={() =>
                              insert(
                                [draft.trim(), w].filter(Boolean).join(", "),
                              )
                            }
                            title="加入触发词"
                          >
                            {used ? "✓ " : "＋ "}
                            {w}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
              {active && (
                <input
                  type="range"
                  aria-label={r + "权重"}
                  min={krea ? -2 : 0}
                  max={krea ? 2 : 1}
                  step={0.05}
                  value={active.strength}
                  onChange={(e) => set(i, active.file, +e.target.value)}
                />
              )}
            </div>
          );
        })}
      {layers.reduce((a, l) => a + (l.role === "角色" ? 0 : l.strength), 0) >
        1.8 && (
        <p className="caution">
          风格叠加较强，如果出现偏色，先调低画风和光影权重。
        </p>
      )}
    </>
  );
}
type Props = {
  close: () => void;
  draft: string;
  use: (
    text: string,
    style?: number,
    light?: boolean,
    layers?: Layer[],
  ) => void;
  krea: boolean;
  look: number;
  light: boolean;
  msg: (s: string) => void;
};
export function Looks(p: Props & { returnTo?: string }) {
  const [id, choose] = useState(Math.max(0, p.look)),
    [only, light] = useState(p.light),
    [tab, setTab] = useState("全部"),
    [index, example] = useState(0),
    [replace, setReplace] = useState(!p.draft.trim());
  const s = styles[id],
    subject = replace ? s.examples[index].subject : p.draft,
    final = compose(subject, id, only, p.krea);
  const show = styles.filter((x) => x.group === tab || tab === "全部");
  return (
    <section
      className="helper looks"
      role="dialog"
      aria-modal="true"
      aria-label="选画风"
    >
      <div className="paneltitle">
        <h2>选画风</h2>
        <small>24 套画风 · 72 条示例</small>
        {p.returnTo && (
          <button className="tiny returnPick" onClick={p.close}>
            {p.returnTo}
          </button>
        )}
        <button aria-label="关闭" onClick={p.close}>
          <X />
        </button>
      </div>
      <div className="lookgrid">
        <div>
          <div className="tabs">
            {["全部", "动漫", "光影", "绘材", "场景"].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  setTab(t);
                  if (t !== "全部" && s.group !== t)
                    choose(styles.find((x) => x.group === t)!.id);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="stylegrid">
            {show.map((x) => (
              <button
                key={x.id}
                aria-pressed={id === x.id}
                onClick={() => {
                  choose(x.id);
                  example(0);
                }}
              >
                <span>
                  {x.colors.map((c) => (
                    <i key={c} style={{ background: c }} />
                  ))}
                </span>
                {x.name}
              </button>
            ))}
          </div>
        </div>
        <div className="lookpreview">
          <h3>{s.name}</h3>
          <div className="tabs">
            <button aria-pressed={!only} onClick={() => light(false)}>
              完整画风
            </button>
            <button aria-pressed={only} onClick={() => light(true)}>
              只借光影
            </button>
          </div>
          <label>画面内容</label>
          <select
            aria-label="画面内容"
            value={replace ? String(index) : "keep"}
            onChange={(e) => {
              const v = e.target.value;
              setReplace(v !== "keep");
              if (v !== "keep") example(+v);
            }}
          >
            {p.draft.trim() && <option value="keep">保留我的描述</option>}
            {s.examples.map((ex, i) => (
              <option value={i} key={ex.label}>
                示例 {i + 1} · {ex.label}
              </option>
            ))}
          </select>
          <label>
            最终提示词{" "}
            <button
              onClick={() =>
                navigator.clipboard
                  .writeText(final)
                  .then(() => p.msg("已复制提示词"))
                  .catch(() => p.msg("请手动选择文字复制"))
              }
            >
              <Copy />
              复制
            </button>
          </label>
          <textarea readOnly value={final} />
          <p>
            {replace && p.draft.trim()
              ? "应用示例会替换当前描述"
              : "切换画风时保留主体描述"}
          </p>
          <button className="primary" onClick={() => p.use(subject, id, only)}>
            <Check />
            应用画风
          </button>
        </div>
      </div>
    </section>
  );
}
type RefProps = Props & {
  initial?: string;
  next: (txt: string) => void;
  files: string[];
  info: LibraryHints;
  layers: Layer[];
  src?: string;
  token: string;
  installed: boolean;
  install: () => void;
  busy: boolean;
  progress: string;
  cancel: () => void;
  error?: string;
};
function LocalCover({ file, token }: { file: string; token: string }) {
  const [src, set] = useState("");
  useEffect(() => {
    const ctrl = new AbortController();
    let link = "";
    fetch("/preview", {
      method: "POST",
      headers: { "X-Mica": token, "Content-Type": "application/json" },
      body: JSON.stringify({ file }),
      signal: ctrl.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.blob();
      })
      .then((b) => {
        if (!ctrl.signal.aborted) {
          link = URL.createObjectURL(b);
          set(link);
        }
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
      if (link) URL.revokeObjectURL(link);
    };
  }, [file, token]);
  return src ? <img className="cover" src={src} alt="本地 LoRA 样图" /> : null;
}
function Pairing({
  p,
  stats,
  tags,
  read,
}: {
  p: RefProps;
  stats: Evidence;
  tags: Tag[];
  read: string;
}) {
  const [expanded, expand] = useState(false);
  const [custom, update] = useState<Layer[] | null>(null);
  const [keep, retain] = useState(!!p.draft.trim());
  const [triggers, add] = useState(true);
  const [style, select] = useState(stats.look);
  const defaults = propose(
    p.files,
    p.info,
    style,
    p.krea,
    p.layers,
    tags.filter((t) => t.score >= 0.35).map((t) => t.text),
  );
  const mix = custom ?? defaults;
  const subject = keep ? p.draft.trim() : read.trim();
  const activated = withTriggers(subject, mix, p.info);
  const text = triggers ? activated : subject,
    final = compose(text, style, false, p.krea);
  const missing = mix.some((l) => !p.files.includes(l.file));
  const roles = p.krea ? [...commonRoles, "叠加 4", "叠加 5"] : commonRoles;
  const mismatch = mix.some((l) => !compatible(l.file, p.info, p.krea));
  const count = defaults.filter(
    (t) => !p.layers.find((x) => x.file === t.file),
  ).length;
  function change(i: number, file: string, v?: number) {
    const next = mix.filter((l) => l.role !== roles[i]);
    if (file) next.push({ role: roles[i], file, strength: v ?? weights[i] ?? 0.5 });
    update(next.sort((a, b) => roles.indexOf(a.role) - roles.indexOf(b.role)));
  }
  return (
    <details
      className="pairing"
      onToggle={(e) => {
        const el = e.currentTarget;
        expand(el.open);
        if (el.open)
          requestAnimationFrame(() => {
            const modal = el.closest(".reader");
            if (modal) modal.scrollTop = 0;
          });
      }}
    >
      <summary>
        搭配本地 LoRA{" "}
        <small>
          {expanded
            ? "返回提词"
            : custom
              ? mix.length + " 项已选"
              : count
                ? count + " 项建议"
                : "手动选择"}
        </small>
      </summary>
      {expanded && (
        <>
          <p>依据本地标签与名称推荐，角色请手动选。</p>
          <div className="picklook">
            <label htmlFor="recipe-look">预设</label>
            <select
              id="recipe-look"
              value={style}
              onChange={(e) => select(+e.target.value)}
            >
              <option value={-1}>只用描述和 LoRA</option>
              {styles.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
          {roles.map((r, i) => {
            const active = mix.find((l) => l.role === r);
            const file = active?.file || "";
            const note = p.info[file];
            return (
              <div className="adapter" key={r}>
                <div className="picklook">
                  <label htmlFor={"layer" + i}>{r}</label>
                  {note?.preview && (
                    <LocalCover key={file} file={file} token={p.token} />
                  )}
                  <select
                    id={"layer" + i}
                    value={file}
                    onChange={(e) => change(i, e.target.value)}
                  >
                    <option value="">不叠加</option>
                    {Array.from(
                      new Set([...(file ? [file] : []), ...p.files]),
                    ).map((x) => (
                      <option
                        value={x}
                        disabled={mix.some((l) => l.file === x && l.role !== r)}
                        key={x}
                      >
                        {defaults.some(
                          (l) =>
                            l.file === x &&
                            l.role === r &&
                            !p.layers.some((y) => y.file === x),
                        )
                          ? "★ "
                          : ""}
                        {p.info[x]?.title ? p.info[x].title + " · " + x : x}
                      </option>
                    ))}
                  </select>
                </div>
                {note?.effect && <p>{note.effect}</p>}
                {active && (
                  <div className="picklook amount">
                    <input
                      type="range"
                      min={p.krea ? -2 : 0}
                      max={p.krea ? 2 : 1}
                      step={0.05}
                      value={active.strength}
                      aria-label={"搭配" + r + "强度"}
                      onChange={(e) => change(i, file, +e.target.value)}
                    />
                    <span>{active.strength.toFixed(2)}</span>
                  </div>
                )}
              </div>
            );
          })}
          {custom && (
            <button className="tiny" onClick={() => update(null)}>
              恢复建议
            </button>
          )}
          {p.draft.trim() && (
            <label className="check">
              <input
                type="checkbox"
                checked={keep}
                onChange={(e) => retain(e.target.checked)}
              />
              保留我写的主体描述
            </label>
          )}
          {subject !== activated && (
            <label className="check">
              <input
                type="checkbox"
                checked={triggers}
                onChange={(e) => add(e.target.checked)}
              />
              带入每个 LoRA 的首个触发词
            </label>
          )}
          {missing && <p className="caution">有本地文件缺失，请重新选择。</p>}
          {mismatch && (
            <p className="caution">底模标注可能不匹配，请核对后再使用。</p>
          )}
          <label>最终提示词</label>
          <textarea readOnly aria-label="组合预览" value={final} />
          {final.length > 2400 && (
            <p className="caution">合并后超过 2400 字，请先精简描述。</p>
          )}
          <button
            className="primary"
            disabled={!subject || missing || final.length > 2400 || p.busy}
            onClick={() => p.use(text, style, false, mix)}
          >
            <Check />
            整套填入
          </button>
          <p>可撤销。回到创作页确认后再生成。</p>
        </>
      )}
    </details>
  );
}

export function Reader(p: RefProps) {
  const [asset, put] = useState<{ src: string; file?: Blob } | undefined>(
      p.initial ? { src: p.initial } : undefined,
    ),
    [source, from] = useState(""),
    [draft, edit] = useState(""),
    [saved, remember] = useState(""),
    [stats, measure] = useState<Evidence>(),
    [tags, rank] = useState<Tag[]>([]),
    [loading, wait] = useState(false),
    [error, fail] = useState(""),
    [ai, analyze] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [box, crop] = useState<Region>(),
    [choosing, pick] = useState(false),
    [preview, show] = useState("");
  function accept(file?: File) {
    if (!file) return;
    if (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > pngBytes
    )
      return fail("请选择 136 MiB 以内的 PNG、JPG 或 WebP");
    analyze(false);
    crop(undefined);
    pick(false);
    show("");
    put({ src: URL.createObjectURL(file), file });
  }
  useEffect(() => {
    if (asset?.file) return () => URL.revokeObjectURL(asset.src);
  }, [asset]);
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (e.clipboardData?.files.length) {
        e.preventDefault();
        accept(e.clipboardData.files[0]);
      }
    };
    window.addEventListener("paste", paste);
    return () => window.removeEventListener("paste", paste);
  });
  useEffect(() => {
    if (!asset) return;
    const a = new AbortController();
    async function go() {
      if (!asset) return;
      fail("");
      wait(true);
      rank([]);
      edit("");
      remember("");
      measure(undefined);
      from("");
      try {
        const blob = asset.file || (await (await fetch(asset.src)).blob());
        const meta = box ? null : await metadata(blob);
        const { pixels, stats, preview } = await raster(asset.src, box);
        if (a.signal.aborted) return;
        show(preview);
        measure(inspect(stats, []));
        if (meta) {
          remember(meta.text);
          if (!ai) {
            from("原文 · " + meta.from + (meta.truncated ? " · 已截短" : ""));
            edit(meta.text);
            return;
          }
        }
        if (!p.installed) return;
        const list = await infer(p.token, pixels, a.signal);
        if (a.signal.aborted) return;
        const evidence = inspect(stats, list);
        measure(evidence);
        rank(list);
        from("推测 · 本地识图");
        edit(suggested(list));
        if (!suggested(list))
          fail(
            list.length
              ? "可展开调整标签，自选要写入的词。"
              : "没有识别到明确的动漫标签，可只借用配色或手写描述。",
          );
      } catch (e) {
        if (!a.signal.aborted)
          fail(e instanceof Error ? e.message : "识别失败，请换图重试");
      } finally {
        if (!a.signal.aborted) wait(false);
      }
    }
    go();
    return () => a.abort();
  }, [asset, p.installed, ai, box]);
  const parts = draft
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const use = (txt: string) => p.use(txt);
  return (
    <section
      className="helper reader"
      role="dialog"
      aria-modal="true"
      aria-label="从图提词"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        accept(e.dataTransfer.files[0]);
      }}
    >
      <div className="paneltitle">
        <h2>从图提词</h2>
        <small>本机识别 · 图片不上传</small>
        <button aria-label="关闭" onClick={p.close}>
          <X />
        </button>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          accept(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {!asset ? (
        <>
          <button className="dropzone" onClick={() => input.current?.click()}>
            <ImagePlus size={30} />
            <strong>拖入、粘贴或选择图片</strong>
            <small>PNG、JPG、WebP · 136 MiB 以内</small>
          </button>
          <div className="row">
            {p.src && (
              <button className="bordered" onClick={() => put({ src: p.src! })}>
                使用当前图片
              </button>
            )}
            <button
              className="bordered"
              onClick={() => put({ src: "before.png" })}
            >
              试试花火样图
            </button>
          </div>
          <p>
            先找 PNG
            里保存的原文。没有原文时，可用动漫识图模型推测标签，无法还原确切模型、参数或原始提示词。
          </p>
        </>
      ) : choosing ? (
        <RegionPicker
          src={asset.src}
          cancel={() => pick(false)}
          apply={(b) => {
            crop(b);
            pick(false);
            analyze(false);
            show("");
          }}
        />
      ) : (
        <div className="readgrid">
          <div>
            <button
              title="换一张图"
              className="photo"
              onClick={() => input.current?.click()}
            >
              <img alt="提词预览" src={preview || asset.src} />
            </button>
            <div className="row crop-tools">
              <button className="tiny" onClick={() => input.current?.click()}>
                换图
              </button>
              <button className="tiny" onClick={() => pick(true)}>
                <Crop />
                框选画面
              </button>
              {box && (
                <button
                  className="tiny"
                  onClick={() => {
                    crop(undefined);
                    show("");
                    analyze(false);
                  }}
                >
                  整图
                </button>
              )}
            </div>
            <div className="row">
              {stats?.palette.map((c) => (
                <button
                  className="swatch"
                  key={c}
                  title={c}
                  style={{ background: c }}
                  onClick={() =>
                    navigator.clipboard
                      .writeText(c)
                      .then(() => p.msg("已复制 " + c))
                      .catch(() => p.msg(c))
                  }
                />
              ))}
            </div>
            {stats && (
              <details open className="facets">
                <summary>画风拆解 · 估计</summary>
                {axes.map((a, i) => (
                  <div key={a}>
                    <b>{a}</b>
                    <span>{stats.cells[i]}</span>
                  </div>
                ))}
                <small>取色和对比来自像素，笔触为建议。</small>
              </details>
            )}
          </div>
          <div>
            {loading && <p className="progress">正在读取图片与本地标签…</p>}
            {source && (
              <>
                <label>
                  {source}
                  {saved && (
                    <button onClick={() => analyze(!ai)}>
                      {ai ? "查看原文" : "重新识图"}
                    </button>
                  )}
                </label>
                <textarea
                  aria-label="识别结果"
                  maxLength={2400}
                  value={draft}
                  onChange={(e) => edit(e.target.value)}
                />
                {tags.length > 0 && (
                  <details>
                    <summary>调整标签 · {tags.length}</summary>
                    <div className="taglist">
                      {tags.map((t) => (
                        <button
                          key={t.text}
                          aria-pressed={parts.includes(t.text)}
                          onClick={() =>
                            edit(
                              (parts.includes(t.text)
                                ? parts.filter((x) => x !== t.text)
                                : [...parts, t.text]
                              ).join(", "),
                            )
                          }
                        >
                          {t.text}
                        </button>
                      ))}
                    </div>
                  </details>
                )}
              </>
            )}
            {saved && ai && !source && (
              <button className="tiny" onClick={() => analyze(false)}>
                查看原文
              </button>
            )}
            {!loading && stats && !p.installed && (!saved || ai) && (
              <>
                <h3>使用本地动漫识图</h3>
                <p>
                  这张图没有可直接使用的原文，或你选择了重新识图。首次下载 WD
                  ViT v3 INT8 约 99 MB，单独用 CPU 运行，无需安装生图引擎。
                </p>
                {p.busy ? (
                  <div className="progress">
                    {p.progress}
                    <button onClick={p.cancel}>取消</button>
                  </div>
                ) : (
                  <button className="primary" onClick={p.install}>
                    下载并识图
                  </button>
                )}
                {p.error && <p className="error">{p.error}</p>}
              </>
            )}
            {stats && !loading && (
              <>
                <div className="hintbox">
                  <small>画风建议</small>
                  <button
                    className="tiny suggestion"
                    disabled={!(p.draft.trim() || draft.trim())}
                    onClick={() =>
                      p.use(p.draft.trim() || draft.trim(), stats.look, false)
                    }
                  >
                    {p.draft.trim() ? "保留描述，套用" : "填入并套用"}「
                    {styles[stats.look].name}」<ArrowRight />
                  </button>
                  <p>{stats.words.slice(0, 3).join(", ")}</p>
                  <button
                    className="tiny"
                    onClick={() =>
                      use(
                        [p.draft, ...stats.words.slice(0, 3)]
                          .filter(Boolean)
                          .join(", "),
                      )
                    }
                  >
                    只借光影与配色
                  </button>
                </div>
                {!!p.files.length && (
                  <Pairing p={p} stats={stats} tags={tags} read={draft} />
                )}
                <div className="row actions">
                  {p.draft && (
                    <button
                      className="bordered"
                      disabled={!draft.trim()}
                      onClick={() => use(p.draft + ", " + draft)}
                    >
                      追加
                    </button>
                  )}
                  <button
                    className="primary"
                    disabled={!draft.trim()}
                    onClick={() => use(draft)}
                  >
                    {p.draft ? "替换描述" : "填入描述"}
                    <ArrowRight />
                  </button>
                </div>
                {!!draft.trim() && (
                  <button className="tiny" onClick={() => p.next(draft)}>
                    用识别结果选画风
                    <ArrowRight />
                  </button>
                )}
                <p>只填入文字。创作页的参考图保持原样。</p>
              </>
            )}
          </div>
        </div>
      )}
      {error && <p className="caution">{error}</p>}
    </section>
  );
}
