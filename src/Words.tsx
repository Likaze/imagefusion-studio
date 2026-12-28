import { useState } from "react";
import { ArrowRight, Check, X } from "lucide-react";
const baskets = [
  [
    "主体",
    ["海边电车", "a red coastal train"],
    ["白猫", "a white cat"],
    ["旅行者", "a traveler carrying a backpack"],
    ["吉他手", "a guitarist playing an electric guitar"],
    ["撑伞的人", "a person with a clear umbrella"],
    ["小狐狸", "a small red fox"],
    ["风车", "a windmill"],
    ["灯塔", "a lighthouse"],
    ["邮差", "a postal worker riding a bicycle"],
    ["无人风景", "scenery, no humans"],
  ],
  [
    "场景",
    ["海岸", "rocky coast, distant islands"],
    ["车站", "a quiet railway station"],
    ["雪山", "distant snow-capped mountains"],
    ["湖面倒影", "a mountain lake with reflections"],
    ["城市天台", "a rooftop overlooking the city"],
    ["旧街巷", "a narrow street with old wooden houses"],
    ["草坡", "a grassy hillside"],
    ["花田", "a field of wildflowers"],
    ["演出舞台", "a live concert stage"],
    ["咖啡馆", "a quiet cafe by the window"],
  ],
  [
    "时间与天气",
    ["清晨", "early morning"],
    ["黄昏", "sunset, warm horizon"],
    ["深夜", "deep night"],
    ["晴空", "clear blue sky"],
    ["积雨云", "towering summer clouds"],
    ["小雨", "light rain, wet ground"],
    ["飘雪", "softly falling snow"],
    ["海雾", "sea mist"],
    ["星空", "a sky full of stars"],
    ["微风", "gentle breeze"],
  ],
  [
    "构图",
    ["特写", "close-up"],
    ["半身", "waist-up portrait"],
    ["全身", "full body"],
    ["远景", "wide establishing shot"],
    ["背影", "seen from behind"],
    ["侧面", "side view"],
    ["俯视", "high angle view"],
    ["低视角", "low angle view"],
    ["居中", "centered composition"],
    ["留白", "negative space"],
  ],
  [
    "细节",
    ["干净线条", "clean precise linework"],
    ["整齐发束", "smooth, neatly grouped strands of hair"],
    ["轮廓光", "soft rim lighting"],
    ["树影", "dappled shadows"],
    ["微弱反光", "subtle reflected light"],
    ["柔和色彩", "soft colors"],
    ["清晰背景", "detailed background"],
    ["水面波纹", "ripples on the water"],
    ["窗户暖光", "warm glowing windows"],
    ["飘落花瓣", "falling petals"],
  ],
] as const;
export function Words({
  draft,
  close,
  apply,
  next,
}: {
  draft: string;
  close: () => void;
  apply: (txt: string) => void;
  next: (txt: string) => void;
}) {
  const [list, set] = useState<string[]>([]);
  const [keep, retain] = useState(!!draft.trim());
  const original = keep ? draft.trim().replace(/[,， ]+$/, "") : "";
  const result = [original, ...list].filter(Boolean).join(", ");
  const bad = !list.length || result.length > 2400;
  return (
    <section
      className="helper wordsBox"
      role="dialog"
      aria-label="中文选词"
      aria-modal="true"
    >
      <div className="paneltitle">
        <h2>中文选词</h2>
        <small>点选中文，自动拼成英文描述</small>
        <button aria-label="关闭选词" onClick={close}>
          <X />
        </button>
      </div>
      <div className="wordLayout">
        <div>
          {baskets.map(([heading, ...options]) => (
            <div key={heading} className="basket">
              <strong>{heading}</strong>
              <div>
                {options.map(([cn, en]) => (
                  <button
                    key={cn}
                    aria-pressed={list.includes(en)}
                    title={en}
                    onClick={() =>
                      set(
                        list.includes(en)
                          ? list.filter((t) => t !== en)
                          : [...list, en],
                      )
                    }
                  >
                    {cn}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="wordDraft">
          <div className="mixTitle">
            <strong>画面描述</strong>
            <button className="tiny" onClick={() => set([])}>
              清空所选
            </button>
          </div>
          <textarea
            readOnly
            aria-label="选词结果"
            placeholder="先选一个主体，再选场景和光线。"
            value={result}
          />
          {draft.trim() && (
            <label className="check">
              <input
                type="checkbox"
                checked={keep}
                onChange={(e) => retain(e.target.checked)}
              />
              保留已有描述
            </label>
          )}
          <p>
            {result.length > 2400
              ? "超过 2400 字，请减少选词。"
              : "填入后还可以改词。选择画风时，保留描述就能沿用这组词。"}
          </p>
          <button
            className="primary"
            disabled={bad}
            onClick={() => next(result)}
          >
            接着选画风
            <ArrowRight />
          </button>
          <button
            className="bordered"
            disabled={bad}
            onClick={() => apply(result)}
          >
            <Check />
            直接填入
          </button>
        </div>
      </div>
    </section>
  );
}
