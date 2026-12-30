import { desktop } from "./desktop";
import {
  useEffect,
  useRef,
  useState,
  useImperativeHandle,
  type Ref,
} from "react";
import { FolderOpen, X } from "lucide-react";
import type { Recipe } from "./Presets";
import { restoreMask, type MaskDraft } from "./LocalEdit";

type Photo = {
  src: string;
  name: string;
  w: number;
  h: number;
  local?: string;
};
export type Slot = {
  recipe: Recipe;
  photo: Photo | null;
  extraPhotos: Photo[];
  art: Photo | null;
  mask: MaskDraft | null;
};
type Draft = Slot & { models: Slot[] };
export type ProjectControls = {
  save: () => void;
  flush: (detach?: boolean) => Promise<boolean>;
};
type Item = {
  name: string;
  id: string;
  rev: number;
  updated: number;
  previous: boolean;
};
type Props = Draft & {
  controls: Ref<ProjectControls>;
  visible: boolean;
  blocked: boolean;
  call: (path: string, data?: unknown) => Promise<any>;
  upload: (photo: Photo) => Promise<string>;
  load: (key: string) => Promise<Photo>;
  output: (name: string) => Promise<Photo>;
  apply: (d: Draft) => void;
  message: (s: string) => void;
};
const cache = new WeakMap<Photo, string>();
// Layers of selection strokes are immutable once confirmed. Avoid walking every
// point and wand span on each keystroke and job progress update.
const selections = new WeakMap<MaskDraft, number>();
let sequence = 0;
export function selectionId(mask: MaskDraft | null) {
  if (!mask) return 0;
  if (!selections.has(mask)) selections.set(mask, ++sequence);
  return selections.get(mask);
}
function fingerprint(d: Draft) {
  return JSON.stringify(
    [d, ...d.models].map((slot) => [
      Object.entries(slot.recipe)
        .filter(
          ([k, v]) =>
            v !== undefined &&
            !(k === "areas" && Array.isArray(v) && !v.length),
        )
        .sort(([a], [b]) => a.localeCompare(b)),
      slot.photo?.src,
      slot.extraPhotos.map(pic => pic.src),
      slot.art?.local,
      selectionId(slot.mask),
    ]),
  );
}
export function Projects(p: Props) {
  const [items, list] = useState<Item[]>([]),
    [drafts, setDrafts] = useState<Item[]>([]);
  const [current, select] = useState(""),
    [status, label] = useState(""),
    [name, edit] = useState(""),
    [locking, lock] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const key = fingerprint(p);
  const saved = useRef(key),
    active = useRef<Item | null>(null),
    temp = useRef(true);
  const serial = useRef<Promise<void>>(Promise.resolve()),
    generation = useRef(0);
  const currentItem = items.find((i) => i.id === current);
  const dirty = key !== saved.current;
  const pending = useRef(false);
  const [writing, busy] = useState(false);
  const failed = useRef<string | null>(null);
  const latest = useRef(key);
  latest.current = key;
  const unsaved = dirty || writing;
  function report(e: unknown) {
    const msg = e instanceof Error ? e.message : "工程操作失败";
    label(msg);
    p.message(msg);
  }
  useEffect(() => {
    const g = generation.current;
    Promise.all([p.call("projects"), p.call("projects", { op: "drafts" })])
      .then(([a, b]) => {
        if (g === generation.current && !active.current) {
          list(a);
          setDrafts(b);
        }
      })
      .catch(report);
  }, []);
  useEffect(() => {
    desktop?.postMessage(unsaved ? "project-dirty" : "project-clean");
    if (!unsaved) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  async function serialize(slot: Slot) {
    let image: string | undefined;
    if (slot.photo) {
      image = cache.get(slot.photo);
      if (!image) {
        image = await p.upload(slot.photo);
        cache.set(slot.photo, image);
      }
    }
    const extraImages: string[] = [];
    for (const photo of slot.extraPhotos) {
      let hash = cache.get(photo);
      if (!hash) {
        hash = await p.upload(photo);
        cache.set(photo, hash);
      }
      extraImages.push(hash);
    }
    return {
      image, extraImages,
      recipe: slot.recipe,
      origin: slot.photo?.local,
      art: slot.art?.local,
      strokes: slot.mask?.strokes || [],
    };
  }
  function persist(copy?: string) {
    const g = generation.current;
    const work = serial.current.then(async () => {
      if (g !== generation.current) throw Error("画布已切换，请重新保存");
      if (copy === undefined && saved.current === key) return;
      const item = active.current;
      const draft = copy === undefined && temp.current;
      busy(true);
      label("保存中…");
      try {
        const doc = await serialize(p);
        const models = [];
        for (const slot of p.models) models.push(await serialize(slot));
        const result = await p.call("projects", {
          op: draft ? "draft" : "save",
          ...(copy !== undefined
            ? {
                name: copy,
                promote:
                  item && temp.current
                    ? { id: item.id, rev: item.rev }
                    : undefined,
              }
            : item
              ? { id: item.id, rev: item.rev, name: item.name }
              : {}),
          doc: { ...doc, models },
        });
        if (copy !== undefined) generation.current++;
        temp.current = draft;
        active.current = (draft ? result.drafts : result.items).find(
          (i: Item) => i.id === result.id,
        );
        saved.current = key;
        select(result.id);
        list(result.items);
        setDrafts(result.drafts);
        label(draft ? "草稿已保存" : "已保存");
        failed.current = null;
      } catch (e) {
        failed.current = key;
        throw e;
      } finally {
        busy(false);
      }
    });
    serial.current = work.catch(() => {});
    return work;
  }
  useEffect(() => {
    if (failed.current === key) return;
    failed.current = null;
    if (!dirty || locking || writing) return;
    label("待保存");
    const t = setTimeout(() => persist().catch(report), 450);
    return () => clearTimeout(t);
  }, [key, locking, current, dirty, writing]);
  function detach() {
    generation.current++;
    active.current = null;
    temp.current = true;
    select("");
    label("");
    saved.current = key;
  }
  async function operate(task: () => Promise<void>) {
    if (pending.current) return false;
    pending.current = true;
    lock(true);
    try {
      await task();
      modal.current?.close();
      edit("");
      return true;
    } catch (e) {
      report(e);
      return false;
    } finally {
      pending.current = false;
      lock(false);
    }
  }
  function manage() {
    if (locking || pending.current) return;
    edit("");
    modal.current?.showModal();
    modal.current?.querySelector("input")?.focus();
    p.call("projects", { op: "drafts" }).then(setDrafts).catch(report);
  }
  useImperativeHandle(p.controls, () => ({
    save() {
      if (temp.current) manage();
      else
        void operate(async () => {
          await persist();
          p.message("工程已保存");
        });
    },
    flush(separate = false) {
      return operate(async () => {
        await persist();
        if (latest.current !== key) throw Error("画布已变化，请再试一次");
        if (separate) detach();
      });
    },
  }));
  async function decode(doc: any): Promise<Slot> {
    const mask = await restoreMask(doc.strokes, doc.recipe.shape);
    const photo = doc.image ? await p.load(doc.image) : null;
    if (photo) {
      cache.set(photo, doc.image);
      photo.local = doc.origin || undefined;
    }
    const art = doc.art ? await p.output(doc.art).catch(() => null) : null;
    if (doc.art && !art) p.message("成图文件缺失，已恢复其他内容");
    const extraPhotos: Photo[] = [];
    for (const hash of doc.extraImages || []) {
      const pic = await p.load(hash);
      cache.set(pic, hash);
      extraPhotos.push(pic);
    }
    return { recipe: doc.recipe, photo, extraPhotos, mask, art };
  }
  function open(item: Item, previous = false, draft = false) {
    if (p.blocked || locking) return;
    void operate(async () => {
      await persist();
      const { rev, doc } = await p.call("projects", {
        op: "open",
        id: item.id,
        previous,
      });
      const models: Slot[] = [];
      for (const slot of doc.models || []) models.push(await decode(slot));
      const loaded = { ...(await decode(doc)), models };
      if (latest.current !== key) throw Error("画布已变化，请再试一次");
      generation.current++;
      active.current = { ...item, rev };
      temp.current = draft;
      saved.current = previous ? "" : fingerprint(loaded);
      select(item.id);
      label(previous ? "恢复中…" : draft ? "草稿已保存" : "已保存");
      p.apply(loaded);
    });
  }
  return (
    <div className="projectBar" hidden={!p.visible}>
      <button disabled={locking || p.blocked} onClick={manage}>
        <FolderOpen />
        工程
      </button>
      <button
        className="saveProject"
        disabled={locking}
        title="保存工程 (Ctrl+S)"
        onClick={() => {
          if (!currentItem) manage();
          else
            void operate(async () => {
              await persist();
              p.message("工程已保存");
            });
        }}
      >
        保存
      </button>
      {!current && !dirty && drafts.length > 0 && (
        <button
          className="resumeDraft"
          disabled={locking || p.blocked}
          onClick={() => open(drafts[0], false, true)}
        >
          恢复草稿
        </button>
      )}
      <div className="projectTabs">
        {items.map((i) => (
          <button
            key={i.id}
            aria-pressed={current === i.id}
            disabled={locking || p.blocked}
            data-raw="true"
            title={i.name}
            onClick={() => current !== i.id && open(i)}
          >
            {i.name}
          </button>
        ))}
      </div>
      <small title={status}>{status || "临时画布"}</small>
      <dialog
        className="modal projectDialog"
        ref={modal}
        onCancel={(e) => {
          if (locking) e.preventDefault();
        }}
      >
        <button
          disabled={locking}
          className="close"
          aria-label="关闭工程管理"
          onClick={() => modal.current?.close()}
        >
          <X />
        </button>
        <h2>创作工程</h2>
        <p>
          临时草稿自动保存在本机。各模型分别保存参数、参考图和已确认的选区，共用画面描述和画风。
        </p>
        <div className="maintRow">
          <input
            aria-label="工程名称"
            maxLength={40}
            value={name}
            placeholder="工程名称"
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.nativeEvent.isComposing &&
                name.trim()
              )
                void operate(() => persist(name.trim()));
            }}
            onChange={(e) => edit(e.target.value)}
          />
          <button
            className="bordered"
            disabled={locking || !name.trim()}
            onClick={() => operate(() => persist(name.trim()))}
          >
            {currentItem ? "另存副本" : "保存为工程"}
          </button>
        </div>
        {currentItem && (
          <>
            <h3>
              {currentItem.name} · 第 {currentItem.rev} 版
            </h3>
            <div className="maintRow">
              <button
                className="bordered"
                disabled={locking}
                onClick={() => operate(() => persist())}
              >
                立即保存
              </button>
              <button
                className="bordered"
                disabled={locking || dirty || !currentItem.previous}
                onClick={() => open(currentItem, true)}
              >
                恢复上一版
              </button>
              <button
                className="bordered"
                disabled={locking}
                onClick={() =>
                  operate(async () => {
                    await persist();
                    detach();
                  })
                }
              >
                转为临时画布
              </button>
              <button
                className="tiny"
                disabled={locking}
                onClick={() => {
                  if (
                    window.confirm("删除工程及其上一版？已导出的作品会保留。")
                  )
                    void operate(async () => {
                      await serial.current;
                      const target = active.current!;
                      list(
                        await p.call("projects", {
                          op: "delete",
                          id: target.id,
                          name: target.name,
                          rev: target.rev,
                        }),
                      );
                      detach();
                    });
                }}
              >
                删除工程
              </button>
            </div>
          </>
        )}
        {status && <p role="status">{status}</p>}
        {drafts.length > 0 && <h3>临时草稿</h3>}
        {drafts.map((d) => (
          <div className="draftRow" key={d.id}>
            <button
              disabled={locking || current === d.id}
              onClick={() => open(d, false, true)}
            >
              {current === d.id ? "当前草稿" : "恢复草稿"} ·{" "}
              {new Date(d.updated * 1000).toLocaleString()}
            </button>
            {current !== d.id && (
              <button
                className="tiny"
                disabled={locking}
                onClick={() => {
                  if (window.confirm("删除这份临时草稿？"))
                    void operate(async () => {
                      setDrafts(
                        await p.call("projects", {
                          op: "delete",
                          draft: true,
                          name: d.name,
                          id: d.id,
                          rev: d.rev,
                        }),
                      );
                    });
                }}
              >
                删除草稿
              </button>
            )}
          </div>
        ))}
        {items.length > 0 && <h3>已保存的工程</h3>}
        {items.map((i) => (
          <button
            className="projectList"
            key={i.id}
            disabled={locking || current === i.id}
            onClick={() => open(i)}
          >
            <span data-raw="true">{i.name}</span>
            <small>{new Date(i.updated * 1000).toLocaleString()}</small>
          </button>
        ))}
      </dialog>
    </div>
  );
}
