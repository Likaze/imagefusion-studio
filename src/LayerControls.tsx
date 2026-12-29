import { useRef } from "react";
import { align, type Patches, type Blend } from "./patch";
import { layersFile } from "./layerFile";
export function LayerControls({
  p,
  sel,
  change,
  say,
  open,
  working,
}: {
  p: Patches;
  sel: number;
  change: () => void;
  say: (s: string) => void;
  open: (f: File) => void;
  working: boolean;
}) {
  const file = useRef<HTMLInputElement>(null);
  const l = p.layers[sel],
    rank = p.order.indexOf(sel);
  function move(n: number) {
    const next = rank + n;
    [p.order[rank], p.order[next]] = [p.order[next], p.order[rank]];
    change();
  }
  function save() {
    const url = URL.createObjectURL(layersFile(p)),
      a = document.createElement("a");
    a.href = url;
    a.download = "ImageFusion-" + p.w + "x" + p.h + ".ifs";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    say("已发起图层工程下载，包含原图、改图、蒙版与混合设置。");
  }
  return (
    <details className="blendControls">
      <summary>图层与对齐</summary>
      <fieldset disabled={working}>
        <div>
          <button className="tiny" onClick={() => file.current?.click()}>
            打开工程
          </button>
          <input
            hidden
            type="file"
            accept=".ifs"
            ref={file}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) open(f);
              e.target.value = "";
            }}
          />
          <button className="tiny" onClick={save}>
            保存图层 .ifs
          </button>
        </div>
        {sel > 0 && l ? (
          <>
            <label>
              <input
                type="checkbox"
                checked={l.visible}
                onChange={(e) => {
                  l.visible = e.target.checked;
                  change();
                }}
              />
              显示图层 {String.fromCharCode(64 + sel)} · 第 {rank + 1} 层
            </label>
            <div>
              <button
                className="tiny"
                disabled={rank === 0}
                onClick={() => move(-1)}
              >
                下移一层
              </button>
              <button
                className="tiny"
                disabled={rank === p.order.length - 1}
                onClick={() => move(1)}
              >
                上移一层
              </button>
            </div>
            <select
              aria-label="混合模式"
              value={l.mode}
              onChange={(e) => {
                l.mode = e.target.value as Blend;
                change();
              }}
            >
              {["正常", "正片叠底", "滤色"].map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <label>不透明度 {l.opacity}%</label>
            <input
              type="range"
              aria-label="图层不透明度"
              min={0}
              max={100}
              value={l.opacity}
              onChange={(e) => {
                l.opacity = Number(e.target.value);
                change();
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={p.stack}
                onChange={(e) => {
                  p.stack = e.target.checked;
                  change();
                }}
              />
              新笔迹与下方蒙版叠加
            </label>
            <label>
              <input
                type="checkbox"
                checked={p.eraseLayer}
                onChange={(e) => {
                  p.eraseLayer = e.target.checked;
                  change();
                }}
              />
              只擦当前层蒙版
            </label>
            <div>
              {(["x", "y"] as const).map((k) => (
                <label key={k}>
                  {k.toUpperCase()}
                  <input
                    type="number"
                    min={-128}
                    max={128}
                    value={l[k]}
                    onChange={(e) => {
                      l[k] = Math.max(
                        -128,
                        Math.min(128, Math.round(+e.target.value)),
                      );
                      change();
                    }}
                  />
                </label>
              ))}
            </div>
            <div>
              <button
                className="tiny"
                onClick={() => {
                  const match = align(p.sources[0], p.sources[sel]);
                  if (!match) return say("没有找到可靠偏移，保留当前设置。");
                  Object.assign(l, match);
                  change();
                  say("已对齐选中来源，蒙版位置不变。");
                }}
              >
                自动对齐
              </button>
              <button
                className="tiny"
                onClick={() => {
                  l.x = l.y = 0;
                  change();
                }}
              >
                偏移归零
              </button>
            </div>
            <p>
              只移动来源图。自动匹配相邻 16 像素内的平移，可切换到候选图核对。
            </p>
          </>
        ) : (
          <p>选中改图后调整蒙版、混合和偏移。</p>
        )}
      </fieldset>
    </details>
  );
}
