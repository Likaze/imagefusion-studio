export type Guide = {
  variant?: import("./Krea").Variant;
  styleRef?: boolean;
  checkpoint?: string;
  control?: string;
  adapter?: string;
  vision?: string;
  kind?: "canny" | "map";
  weight?: number;
  influence?: number;
  guideOnly?: boolean;
  combine?: "average" | "norm average" | "concat" | "add" | "subtract";
};
export type Resources = Record<
  "checkpoint" | "control" | "adapter" | "vision",
  string[]
> & { plugin: boolean; external?:string; checkInfo?:Record<string,{kind:string;reason:string}> };
export function Guidance({
  files,
  guide: g,
  change,
  reference,
  masked,
  grouped,
  professional,
  refine,
  allow,
  permit,
  refresh,
  pin,
}: {
  files: Resources;
  guide: Guide;
  change: (g: Guide) => void;
  reference: boolean;
  masked: boolean;
  grouped: boolean;
  professional: boolean;
  refine: boolean;
  allow: boolean;
  permit: (b: boolean) => void;
  refresh: () => void;
  pin: () => void;
}) {
  function choose(
    k: "control" | "adapter" | "vision",
    label: string,
    folder: string,
    empty = "关闭",
  ) {
    const selected = g[k] || "";
    return (
      <>
        <label>{label}</label>
        <select
          aria-label={label}
          value={selected}
          onChange={(e) => {
            const next = { ...g, [k]: e.target.value || undefined };
            if (k === "adapter") {
              permit(false);
              if (!next.adapter) delete next.vision;
            }
            change(next);
          }}
        >
          <option value="">{empty}</option>
          {selected && !files[k].includes(selected) && (
            <option value={selected}>缺失 · {selected}</option>
          )}
          {files[k].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
        <small>data/models/{folder}</small>
      </>
    );
  }
  return (
    <details className="guidance">
      <summary>参考控制{g.control || g.adapter ? " · 已选择" : ""}</summary>
      <p>仅使用自己信任、与 SDXL 匹配的 safetensors。自备文件无官方校验。</p>
      <button className="tiny" onClick={refresh}>
        刷新本地模型
      </button>
      {!reference ? (
        <p>导入参考图后可启用 ControlNet 和 IP-Adapter。</p>
      ) : refine ? (
        <p>分块精修时关闭参考控制。</p>
      ) : (
        <>
          <div className="maintRow">
            <button
              className="tiny"
              disabled={!g.control || masked}
              onClick={() =>
                change({
                  ...g,
                  kind: "map",
                  guideOnly: true,
                  weight: 0.9,
                  adapter: undefined,
                  vision: undefined,
                })
              }
            >
              姿态图预设
            </button>
            <button
              className="tiny"
              disabled={!g.adapter || !g.vision || masked}
              onClick={() => {
                pin();
                change({
                  ...g,
                  control: undefined,
                  guideOnly: true,
                  influence: 0.8,
                });
              }}
            >
              人物参考预设
            </button>
          </div>
          <p>
            姿态图需匹配的 ControlNet。人物参考需配套的 IP-Adapter
            与视觉编码器，会固定种子。预设只启用对应控制。
          </p>
          {choose("control", "ControlNet", "controlnet")}
          {g.control && (
            <>
              <label>控制图来源</label>
              <select
                aria-label="控制图来源"
                value={g.kind || "canny"}
                onChange={(e) =>
                  change({ ...g, kind: e.target.value as Guide["kind"] })
                }
              >
                <option value="canny">提取轮廓 · Canny</option>
                <option value="map">直接使用控制图（姿态、深度等）</option>
              </select>
              <label>结构强度 {g.weight ?? 0.7}</label>
              <input
                aria-label="结构强度"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={g.weight ?? 0.7}
                onChange={(e) => change({ ...g, weight: +e.target.value })}
              />
            </>
          )}
          {choose("adapter", "IP-Adapter", "ipadapter")}
          {g.adapter && (
            <>
              {choose(
                "vision",
                "CLIP Vision",
                "clip_vision",
                "选择配套视觉编码器",
              )}
              {grouped && professional && <>
                <label>多图融合方式</label>
                <select aria-label="多图融合方式" value={g.combine ?? "average"}
                  onChange={e=>change({...g,combine:e.target.value as Guide["combine"]})}>
                  <option value="average">平均 · 推荐</option>
                  <option value="norm average">归一化平均</option>
                  <option value="concat">拼接 · 显存占用较高</option>
                  <option value="add">相加</option>
                  <option value="subtract">相减 · 第一张减去其余图的均值</option>
                </select>
                <small>各图居中裁为 512×512。ControlNet 和图生图只取第一张，IP-Adapter 使用整组。</small>
              </>}
              <label>参考强度 {g.influence ?? 0.55}</label>
              <input
                aria-label="参考强度"
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={g.influence ?? 0.55}
                onChange={(e) => change({ ...g, influence: +e.target.value })}
              />
              {!files.plugin ? (
                <p>
                  缺少
                  data/custom_nodes/ComfyUI_IPAdapter_plus，可先导出工作流。
                </p>
              ) : (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={allow}
                    onChange={(e) => permit(e.target.checked)}
                  />
                  信任并允许本次任务执行 IP-Adapter 插件代码
                </label>
              )}
            </>
          )}
          {(g.control || g.adapter) && !masked && (
            <label className="check">
              <input
                type="checkbox"
                checked={!!g.guideOnly}
                onChange={(e) => change({ ...g, guideOnly: e.target.checked })}
              />
              只作控制参考，从空白潜空间生成
            </label>
          )}
        </>
      )}
    </details>
  );
}
