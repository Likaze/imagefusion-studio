"""Bounded session queue. Callers serialize mutations with the app lock."""

import secrets
import guidance
from image_limits import MAX_STYLE_REFS


def copies(data):
    count = data.get("copies", 1)
    if type(count) is not int or not 1 <= count <= 12 or (
        count != 1 and (not (data.get("key") == "krea" or (data.get("key") == "anime" and "trials" in data)) or data.get("action") != "run")
    ):
        raise ValueError("每批可生成 1 到 12 张")
    return count


class Ticket:
    def __init__(self, data, staged):
        self.id = secrets.token_hex(8)
        copies(data)
        self.data = data.copy()
        ids = data.get("staged", [])
        mask = data.get("mask")
        if (
            not isinstance(ids, list)
            or len(ids) > 12
            or mask is not None
            and (len(ids) != 1 or data["key"] not in ("anime", "krea"))
        ):
            raise ValueError("选区或批量输入无效")
        if data.get("key") in ("krea", "anime") and len(ids) > 1:
            guide = data.get("guide")
            if len(ids) > MAX_STYLE_REFS or not guidance.supports_group(data["key"], guide):
                raise ValueError("多图需要画风参考或 IP-Adapter，最多六张")
        ids = ids + ([mask] if mask is not None else [])
        if any(not isinstance(k, str) or k not in staged for k in ids) or len(
            set(ids)
        ) != len(ids):
            raise ValueError("请重新导入图片")
        self.inputs = {k: staged.pop(k)[0] for k in ids}
        self.result = {}

    def amount(self):
        return copies(self.data) if self.data["key"] in ("krea", "anime") else max(1, len(self.data.get("staged", [])))

    def detail(self):
        info = dict(
            id=self.id,
            key=self.data["key"],
            amount=self.amount(),
        )
        return info | self.result

    def release(self):
        for path in self.inputs.values():
            try:
                path.unlink(missing_ok=True)
            except OSError:
                pass  # the next launch also clears temporary inputs
        self.inputs.clear()


class Queue:
    def __init__(self):
        self.waiting = []
        self.history = []
        self.paused = False
        self.active = None
        self.closing = False

    def available(self):
        if self.closing or len(self.waiting) >= 12:
            raise ValueError("等待队列已满或正在退出")

    def snapshot(self):
        return dict(
            paused=self.paused,
            waiting=[t.detail() for t in self.waiting],
            history=[t.detail() for t in self.history],
        )

    def finish(self, job):
        ticket = self.active
        self.active = None
        if ticket.data["action"] != "run":
            ticket.release()
            return
        completed = len(job.get("files", []))
        retry = job["state"] == "error" and completed < ticket.amount()
        if retry and completed and ticket.data["key"] in ("anime", "krea"):
            # References and masks belong to every remaining output.
            ticket.data["copies"] = ticket.amount() - completed
            if "trials" in ticket.data:
                ticket.data["trials"]=ticket.data["trials"][completed:]
            elif ticket.data.get("seed") is not None:
                ticket.data["seed"] = (ticket.data["seed"] + completed) % 2**53
        elif retry and completed:
            ids = ticket.data["staged"]
            for key in ids[:completed]:
                try:
                    ticket.inputs.pop(key).unlink(missing_ok=True)
                except OSError:
                    pass
            ticket.data["staged"] = ids[completed:]
        if not retry:
            ticket.release()
        ticket.result = dict(
            label=job["label"], state=job["state"], completed=completed, retry=retry
        )
        self.history.insert(0, ticket)
        while len(self.history) > 10:
            self.history.pop().release()

    def control(self, op, identifier):
        if op in ("pause", "resume"):
            self.paused = op == "pause"
            return
        if op not in ("remove", "retry", "first", "forget"):
            raise ValueError("队列操作无效")
        items = self.history if op in ("retry", "forget") else self.waiting
        for ticket in items:
            if ticket.id != identifier:
                continue
            if op == "retry":
                self.available()
                if not ticket.result.get("retry"):
                    raise ValueError("无法重试此项")
                ticket.id = secrets.token_hex(8)
                ticket.result = {}
                self.waiting.append(ticket)
                items.remove(ticket)
            elif op == "first":
                items.remove(ticket)
                items.insert(0, ticket)
            else:
                items.remove(ticket)
                ticket.release()
            return
        raise ValueError("任务状态已变化，请刷新")
