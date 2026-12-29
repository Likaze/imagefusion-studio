import { ArrowUp, Pause, Play, X, RotateCw } from "lucide-react";
type Item = {
  id: string;
  key: string;
  amount: number;
  label?: string;
  retry?: boolean;
  completed?: number;
};
export type QueueInfo = { paused: boolean; waiting: Item[]; history: Item[] };
export function QueuePanel({
  info,
  control,
  active,
  cancel,
  titles,
}: {
  info: QueueInfo;
  control: (op: string, id?: string) => void;
  active?: string;
  cancel: () => void;
  titles: Record<string, { title: string }>;
}) {
  return (
    <>
      <h2>任务队列</h2>
      <p>
        按顺序在本机处理，最多等待 12
        项。暂停后会先完成当前任务。退出工作室将清空队列。
      </p>
      <div className="queueLine">
        <strong>
          {info.paused ? "已暂停" : "自动运行"} · 等待 {info.waiting.length}
        </strong>
        <button
          className="bordered"
          onClick={() => control(info.paused ? "resume" : "pause")}
        >
          {info.paused ? (
            <>
              <Play />
              恢复队列
            </>
          ) : (
            <>
              <Pause />
              暂停队列
            </>
          )}
        </button>
      </div>
      {active && (
        <div className="queueLine">
          <span>{active}</span>
          <button className="tiny" onClick={cancel}>
            取消当前
          </button>
        </div>
      )}
      {info.waiting.map((item, i) => (
        <div className="queueLine" key={item.id}>
          <span>
            {i + 1}　{titles[item.key]?.title ?? item.key} · {item.amount} 张
          </span>
          {i > 0 && (
            <button title="移到最前" onClick={() => control("first", item.id)}>
              <ArrowUp />
            </button>
          )}
          <button title="移出队列" onClick={() => control("remove", item.id)}>
            <X />
          </button>
        </div>
      ))}
      <h3>本次运行 · 最近 10 项</h3>
      <p>成图保存在作品页。重试只处理未完成的输入。</p>
      {!info.history.length && <p>暂无记录</p>}
      {info.history.map((item) => (
        <div className="queueLine" key={item.id}>
          <span>
            {titles[item.key]?.title ?? item.key}
            <small>{item.label}</small>
          </span>
          {item.retry && (
            <button className="tiny" onClick={() => control("retry", item.id)}>
              <RotateCw />
              重试 {item.amount} 张
            </button>
          )}
          <button
            title="清除记录和暂存输入"
            onClick={() => control("forget", item.id)}
          >
            <X />
          </button>
        </div>
      ))}
    </>
  );
}
