import { useState } from "react";
import { ShieldCheck } from "lucide-react";
const labels = {
  valid: "校验通过",
  ready: "入口完整",
  blocked: "链接或路径异常，请手动处理",
  missing: "缺失",
  mismatch: "源文件版本不符",
  broken: "损坏或版本不符",
  saved: "已备份",
  imported: "已导入",
};
export type Report = {
  rows: { name: string; state: keyof typeof labels }[];
  backup: string | null;
};
export function Maintenance<K extends string>({
  packs,
  busy,
  job,
  start,
  setup,
  device,
}: {
  packs: Record<K, { title: string }>;
  busy: boolean;
  job: { key?: K | "runtime"; report?: Report };
  start: (args: Record<string, unknown>) => unknown;
  setup: (key: K | "runtime") => void;
  device: string;
}) {
  const [key, choose] = useState<K | "runtime">(
    job.report && job.key ? job.key : "runtime",
  );
  const [path, edit] = useState("");
  const report = job.key === key ? job.report : null;
  const [confirm, ask] = useState(false);
  function run(op: string) {
    ask(false);
    start({
      action: "maintenance",
      key,
      op,
      confirm: op === "repair",
      path: op === "reuse" ? path : "",
    });
  }
  const broken = report?.rows.some((row) => row.state === "broken");
  return (
    <section className="maint">
      <h3>
        <ShieldCheck size={18} />
        本机环境
      </h3>
      <p>{device}</p>
      <div className="maintRow">
        <select
          aria-label="维护组件"
          value={key}
          disabled={busy}
          onChange={(e) => {
            choose(e.target.value as K | "runtime");
            ask(false);
          }}
        >
          <option value="runtime">ComfyUI Portable</option>
          {(Object.keys(packs) as K[]).map((k) => (
            <option key={k} value={k}>
              {packs[k].title}
            </option>
          ))}
        </select>
        <button
          className="bordered"
          disabled={busy}
          onClick={() => run("audit")}
        >
          {key === "runtime" ? "检查引擎入口" : "校验本地文件"}
        </button>
        {key === "runtime" && (
          <button
            className="bordered"
            disabled={busy}
            onClick={() => start({ action: "check", key: "runtime" })}
          >
            检测 CUDA 和节点
          </button>
        )}
      </div>
      {key !== "runtime" && (
        <>
          <div className="maintRow">
            <input
              aria-label="已有模型目录"
              placeholder="粘贴本机模型目录，留空使用内置 ComfyUI 的 models"
              value={path}
              disabled={busy}
              onChange={(e) => edit(e.target.value)}
            />
            <button
              className="bordered"
              disabled={busy}
              onClick={() => run("reuse")}
            >
              校验并导入
            </button>
          </div>
          <p>
            仅复制清单中缺少的文件，保留原件。不会联网、覆盖文件或递归搜索硬盘。
          </p>
        </>
      )}
      {report && (
        <div aria-live="polite">
          {report.rows.map((row) => (
            <div key={row.name} className="maintResult">
              <code>{row.name}</code>
              <strong>{labels[row.state]}</strong>
            </div>
          ))}
          {report.backup && <p>备份已保存到 data/{report.backup}</p>}
          {broken &&
            (confirm ? (
              <div>
                <p>
                  将重新校验，并把仍不匹配的文件
                  {key === "runtime"
                    ? "或不完整的整个引擎目录（含自定义内容）"
                    : ""}
                  移到 data/backup。安装需另行确认。
                </p>
                <div className="maintRow">
                  <button
                    className="bordered"
                    disabled={busy}
                    onClick={() => run("repair")}
                  >
                    确认移至备份
                  </button>
                  <button onClick={() => ask(false)}>返回</button>
                </div>
              </div>
            ) : (
              <button
                className="bordered"
                disabled={busy}
                onClick={() => ask(true)}
              >
                备份异常项
              </button>
            ))}
          {!broken &&
            report.rows.some((row) =>
              ["missing", "mismatch", "saved"].includes(row.state),
            ) && (
              <button
                className="bordered"
                disabled={busy}
                onClick={() => setup(key)}
              >
                查看补装清单
              </button>
            )}
        </div>
      )}
    </section>
  );
}
