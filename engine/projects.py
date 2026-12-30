"""Named local workspaces. Assets and both revisions live in gallery.db."""

import hashlib
import json
import re
import sqlite3
import time
import uuid

from image_limits import MAX_STYLE_REFS, MAX_EDGE
import presets
import guidance


def prepare(c):
    c.execute("""CREATE TABLE IF NOT EXISTS projects(
        id TEXT PRIMARY KEY, name TEXT COLLATE NOCASE UNIQUE NOT NULL,
        rev INTEGER NOT NULL, updated INTEGER NOT NULL,
        body TEXT NOT NULL, previous TEXT)""")
    c.execute("""CREATE TABLE IF NOT EXISTS project_images(
        id TEXT PRIMARY KEY, png BLOB NOT NULL)""")
    if "draft" not in {r[1] for r in c.execute("PRAGMA table_info(projects)")}:
        c.execute("ALTER TABLE projects ADD COLUMN draft INTEGER NOT NULL DEFAULT 0")
    # Cleanup only at startup, never between upload and commit in another window.
    c.execute("""CREATE TABLE IF NOT EXISTS art_inputs(
        file TEXT PRIMARY KEY, images TEXT NOT NULL, strokes TEXT NOT NULL)""")
    refs = set()
    for (images,) in c.execute("SELECT images FROM art_inputs"):
        try:
            refs.update(json.loads(images))
        except (TypeError, ValueError):
            return
    for pair in c.execute("SELECT body,previous FROM projects"):
        for item in pair:
            if item:
                try:
                    doc = json.loads(item)
                    for slot in [doc, *doc.get("models", [])]:
                        if slot.get("image"):
                            refs.add(slot["image"])
                        refs.update(slot.get("extraImages", []))
                except (AttributeError, ValueError, TypeError):
                    return
    orphan = [
        (i,) for (i,) in c.execute("SELECT id FROM project_images") if i not in refs
    ]
    c.executemany("DELETE FROM project_images WHERE id=?", orphan)


def upload(c, raw):
    digest = hashlib.sha256(raw).hexdigest()
    if not c.execute("SELECT 1 FROM project_images WHERE id=?", (digest,)).fetchone():
        c.execute("INSERT OR IGNORE INTO project_images VALUES(?,?)", (digest, raw))
    return digest


def image(c, digest):
    row = c.execute("SELECT png FROM project_images WHERE id=?", (digest,)).fetchone()
    if not row or hashlib.sha256(row[0]).hexdigest() != digest:
        raise ValueError("工程图片缺失或已损坏")
    return row[0]


def items(c, draft=False):
    return [
        dict(id=i, name=n, rev=r, updated=t, previous=bool(p))
        for i, n, r, t, p in c.execute(
            "SELECT id,name,rev,updated,previous IS NOT NULL FROM projects WHERE draft=? ORDER BY CASE WHEN draft THEN -updated ELSE rowid END, rowid DESC LIMIT 50",
            (int(draft),),
        )
    ]


def validate_slot(c, doc):
    if not isinstance(doc, dict):
        raise ValueError("工程格式不正确")
    recipe = presets.normalize(doc.get("recipe"), project=True)
    ref, art, origin = doc.get("image"), doc.get("art"), doc.get("origin")
    for name in (art, origin):
        if name is not None and (
            not isinstance(name, str)
            or not re.fullmatch(r"Mica_(?:[0-9]+_|mix_[0-9a-f]{16})\.png", name)
        ):
            raise ValueError("作品名称无效")
    if ref is not None and (
        not isinstance(ref, str)
        or not c.execute("SELECT 1 FROM project_images WHERE id=?", (ref,)).fetchone()
    ):
        raise ValueError("请重新选择工程参考图")
    strokes = doc.get("strokes", [])
    if (
        not isinstance(strokes, list)
        or len(strokes) > 4096
        or (strokes and (not ref or recipe["refine"] or recipe.get("guide", {}).get("styleRef")))
        or (recipe["refine"] and not ref)
    ):
        raise ValueError("工程选区无效")
    count = 0
    for stroke in strokes:
        if (
            not isinstance(stroke, dict)
            or type(stroke.get("erase")) is not bool
            or type(stroke.get("diameter")) not in (float, int)
            or not 0 < stroke["diameter"] <= 4096
        ):
            raise ValueError("画笔设置无效")
        if "spans" in stroke:
            spans = stroke["spans"]
            if not isinstance(spans, list) or not 0 < len(spans) <= 60000:
                raise ValueError("选区过大")
            count += len(spans)
            w, h = recipe["shape"]
            if count > 180000 or any(
                not isinstance(r, list)
                or len(r) != 3
                or any(type(v) is not int for v in r)
                or not (0 <= r[0] < w and 0 <= r[1] < h and 0 < r[2] <= w - r[0])
                for r in spans
            ):
                raise ValueError("选区范围无效")
            continue
        points = stroke.get("points")
        if not isinstance(points, list) or not points:
            raise ValueError("笔迹无效")
        count += len(points)
        if count > 180000 or any(
            not isinstance(pt, list)
            or len(pt) != 2
            or any(type(x) not in (float, int) or not -MAX_EDGE <= x <= MAX_EDGE for x in pt)
            for pt in points
        ):
            raise ValueError("笔迹过长或超出范围")
    guide = guidance.validate(
        doc["recipe"].get("guide"), recipe["key"], ref, recipe["refine"], project=True
    )
    if guide:
        recipe["guide"] = guide
    slot = dict(recipe=recipe, image=ref, art=art, origin=origin, strokes=strokes)
    extras = doc.get("extraImages", [])
    if (not isinstance(extras, list) or len(extras) >= MAX_STYLE_REFS or
            (extras and (not ref or strokes or not guidance.supports_group(recipe["key"], guide)))):
        raise ValueError("请检查工程的参考图")
    if extras:
        for digest in extras:
            if not isinstance(digest, str) or not c.execute(
                "SELECT 1 FROM project_images WHERE id=?", (digest,)
            ).fetchone():
                raise ValueError("工程缺少参考图")
        slot["extraImages"] = extras
    return slot


def validate(c, doc):
    # Older projects have one active canvas only. Model filenames are derived
    # from validated recipes; nested histories and plugin permissions never persist.
    main = validate_slot(c, doc)
    slots = doc.get("models", [])
    if not isinstance(slots, list):
        raise ValueError("模型画布格式无效")
    seen = set()
    others = []
    for slot in [main, *slots]:
        if not isinstance(slot, dict) or "models" in slot:
            raise ValueError("模型画布格式无效")
        clean = main if slot is main else validate_slot(c, slot)
        recipe = clean["recipe"]
        model = (recipe["key"], recipe.get("guide", {}).get("checkpoint"))
        if model in seen:
            raise ValueError("同一模型存在多个画布")
        seen.add(model)
        if clean is not main:
            others.append(clean)
    if others:
        main["models"] = others
    return main


def action(c, data):
    op = data.get("op")
    ident = data.get("id")
    if op == "drafts":
        return items(c, True)
    if op == "open":
        row = c.execute(
            "SELECT rev,body,previous FROM projects WHERE id=?", (ident,)
        ).fetchone()
        if row is None or data.get("previous") and not row[2]:
            raise ValueError("找不到该工程版本")
        return dict(
            rev=row[0],
            doc=validate(c, json.loads(row[2] if data.get("previous") else row[1])),
        )
    if op not in ("save", "draft", "delete"):
        raise ValueError("无效工程操作")
    c.execute("BEGIN IMMEDIATE")
    if op == "delete":
        if not c.execute(
            "DELETE FROM projects WHERE id=? AND rev=? AND name=?",
            (ident, data.get("rev"), data.get("name")),
        ).rowcount:
            raise ValueError("工程已变化，请重新打开")
        return items(c, data.get("draft") is True)
    draft = op == "draft"
    if draft and ident is None:
        data = dict(data, name="draft-" + uuid.uuid4().hex)
    name = presets.text(data.get("name"), 40).strip()
    if not name:
        raise ValueError("请填写工程名称")
    body = json.dumps(
        validate(c, data.get("doc")),
        ensure_ascii=False,
        allow_nan=False,
        separators=(",", ":"),
    )
    if len(body) > 8000000:
        raise ValueError("选区太复杂，工程未写入")
    now = int(time.time())
    try:
        if ident is None:
            if len(items(c, draft)) >= 50:
                if draft:
                    raise ValueError("已有 50 个临时草稿，请保存为工程或整理旧草稿")
                raise ValueError("已保存 50 个工程，请先整理旧工程")
            ident = uuid.uuid4().hex
            c.execute(
                "INSERT INTO projects(id,name,rev,updated,body,previous,draft) VALUES(?,?,1,?,?,NULL,?)",
                (ident, name, now, body, int(draft)),
            )
        else:
            if not c.execute(
                """UPDATE projects SET name=?,updated=?,rev=rev+1,
                previous=CASE WHEN body=? THEN previous ELSE body END,body=?
                WHERE id=? AND rev=? AND draft=?""",
                (name, now, body, body, ident, data.get("rev"), int(draft)),
            ).rowcount:
                raise ValueError("工程已在其他窗口变化，请另存为新工程")
        source = data.get("promote")
        if source is not None:
            if (
                draft
                or not isinstance(source, dict)
                or not c.execute(
                    "DELETE FROM projects WHERE id=? AND draft=1 AND rev=?",
                    (source.get("id"), source.get("rev")),
                ).rowcount
            ):
                raise ValueError("草稿已变化，请重新打开")
    except sqlite3.IntegrityError as exc:
        raise ValueError("工程重名，请换一个名字") from exc
    return dict(id=ident, items=items(c), drafts=items(c, True))
