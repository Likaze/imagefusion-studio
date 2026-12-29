export type Area = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  strength: number;
};
export function Regions({
  areas,
  change,
  shape,
}: {
  areas: Area[];
  change: (v: Area[]) => void;
  shape: number[];
}) {
  function set(i: number, patch: Partial<Area>) {
    change(areas.map((a, j) => (i === j ? { ...a, ...patch } : a)));
  }
  return (
    <details className="guidance">
      <summary>区域提示词 · {areas.length}/4</summary>
      <p>先写全图描述，再分别指定局部内容。空白区域不参与生成。</p>
      <div className="regionMap" style={{ aspectRatio: shape[0] / shape[1] }}>
        {areas.map((a, i) => (
          <span
            key={i}
            style={{
              left: a.x + "%",
              top: a.y + "%",
              width: a.width + "%",
              height: a.height + "%",
              background: ["#00ab8644", "#e1933844", "#735eea44", "#eb557044"][
                i
              ],
            }}
          >
            {i + 1}
          </span>
        ))}
      </div>
      {areas.map((a, i) => (
        <div className="regionEntry" key={i}>
          <div className="maintRow">
            <strong>区域 {i + 1}</strong>
            <button
              className="tiny"
              onClick={() => change(areas.filter((_, j) => i !== j))}
            >
              移除
            </button>
          </div>
          <textarea
            rows={2}
            aria-label={"区域描述 " + (i + 1)}
            maxLength={480}
            value={a.text}
            placeholder="red dress, golden hair"
            onChange={(e) => set(i, { text: e.target.value })}
          />
          <div className="regionNumbers">
            {(["x", "y", "width", "height"] as const).map((k, j) => {
              const min = j < 2 ? 0 : 5,
                max = j < 2 ? 95 : 100 - (j === 2 ? a.x : a.y);
              return (
                <label key={k}>
                  {["左", "上", "宽", "高"][j]} %
                  <input
                    type="number"
                    min={min}
                    max={max}
                    value={a[k]}
                    onChange={(e) => {
                      const n = Math.max(
                        min,
                        Math.min(max, Math.round(+e.target.value)),
                      );
                      set(i, {
                        [k]: n,
                        ...(k === "x"
                          ? { width: Math.min(a.width, 100 - n) }
                          : k === "y"
                            ? { height: Math.min(a.height, 100 - n) }
                            : {}),
                      });
                    }}
                  />
                </label>
              );
            })}
          </div>
          <label>
            强度 {a.strength}
            <input
              type="range"
              min={0.1}
              max={2}
              step={0.1}
              value={a.strength}
              onChange={(e) => set(i, { strength: +e.target.value })}
            />
          </label>
        </div>
      ))}
      <button
        className="tiny"
        disabled={areas.length >= 4}
        onClick={() =>
          change([
            ...areas,
            {
              x: (areas.length % 2) * 50,
              y: areas.length > 1 ? 50 : 0,
              width: 50,
              height: areas.length > 1 ? 50 : 100,
              text: "",
              strength: 1,
            },
          ])
        }
      >
        添加区域
      </button>
    </details>
  );
}
