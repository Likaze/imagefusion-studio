const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  z = require("node:zlib");
function load(name) {
  const source = require("esbuild").buildSync({
    entryPoints: ["src/" + name + ".ts"],
    bundle: true,
    platform: "node",
    write: false,
    format: "cjs",
  }).outputFiles[0].text;
  const m = { exports: {} };
  new Function("module", "exports", source)(m, m.exports);
  return m.exports;
}
const { metadata, suggested, inspect } = load("insight"),
  { styles, compose } = load("styles");
function png(kind, key, val) {
  const bytes = Buffer.from(val);
  const value =
    kind === "zTXt"
      ? Buffer.concat([Buffer.from([0]), z.deflateSync(bytes)])
      : kind === "iTXt"
        ? Buffer.concat([Buffer.alloc(4), bytes])
        : bytes;
  const chunk = Buffer.concat([Buffer.from(kind + key + "\0"), value]),
    len = Buffer.alloc(4),
    crc = Buffer.alloc(4);
  len.writeUInt32BE(chunk.length - 4);
  crc.writeUInt32BE(z.crc32(chunk));
  return new Blob([
    Buffer.from("89504e470d0a1a0a", "hex"),
    len,
    chunk,
    crc,
    Buffer.from("0000000049454e44ae426082", "hex"),
  ]);
}
test("24 styles, 72 individual prompts", () => {
  assert.equal(styles.length, 24);
  assert.equal(
    new Set(styles.flatMap((s) => s.examples.map((e) => e.subject))).size,
    72,
  );
  for (const s of styles) {
    assert.equal(s.parts.length, 6);
    assert.equal(s.examples.length, 3);
    assert.equal(
      compose("keep", s.id, true, false),
      "keep, " + s.parts[0] + ", " + s.parts[4],
    );
    assert.ok(compose("keep", s.id, false, true).includes("Render the scene"));
    assert.equal(compose("", s.id, false, false), "");
  }
});
test("Comfy graph follows positive branch only", async () => {
  const g = {
    a: {
      class_type: "KSampler",
      inputs: { positive: ["b", 0], negative: ["d", 0] },
    },
    b: { inputs: { conditioning: ["c", 0] } },
    c: { class_type: "CLIPTextEncode", inputs: { text: "夜里的火车" } },
    d: { class_type: "CLIPTextEncode", inputs: { text: "never" } },
  };
  assert.equal(
    (await metadata(png("iTXt", "prompt", JSON.stringify(g)))).text,
    "夜里的火车",
  );
  g.b.inputs.conditioning = ["b", 0];
  assert.equal(await metadata(png("tEXt", "prompt", JSON.stringify(g))), null);
});
test("positive text in compressed and plain PNG", async () => {
  for (const type of ["zTXt", "tEXt", "iTXt"]) {
    const m = await metadata(
      png(type, "parameters", "red fox\nNegative prompt: ignore\nSteps: 32"),
    );
    assert.equal(m.text, "red fox");
  }
});
test("ignore oversized chunks and bad input", async () => {
  assert.equal(
    await metadata(png("zTXt", "parameters", "q".repeat(1048577))),
    null,
  );
  assert.equal(await metadata(new Blob(["junk"])), null);
  const m = await metadata(png("tEXt", "parameters", "x".repeat(2430)));
  assert.equal(m.text.length, 2400);
  assert.ok(m.truncated);
});
test("overlay labels need manual opt-in", () => {
  const tags = [
    "sunflower",
    "sunlight",
    "watermark",
    "blurry",
    "straw hat",
    "jpeg artifacts",
  ].map((text) => ({ text, score: 0.8 }));
  assert.equal(suggested(tags), "sunflower, sunlight, straw hat");
  const e = inspect(new Uint8ClampedArray(96 * 96 * 4).fill(155), tags);
  assert.equal(e.cells.length, 6);
  assert.equal(e.look, 0);
  assert.equal(e.words[0], "sunlight");
});
const { propose, withTriggers } = load("recipe");
const files = [
  "Krea2-sunflower",
  "unmarked sunflower",
  "SDXL-Character-sunflower",
  "test",
  "sunlight",
  "obj",
];
const info = {
  test: {
    title: "sunflower",
    tags: [],
    base: "Illustrious",
    words: ["golden"],
  },
  sunlight: {
    title: "lighting",
    tags: ["sunlight"],
    base: "SDXL",
    words: ["soft light"],
  },
  obj: { title: "sunflower", base: "Krea 2", words: ["k2"], tags: [] },
};
test("family, tags and style suggestions do not infer character", () => {
  const a = propose(files, info, 0, false, [], ["sunlight"]);
  assert.deepEqual(a, [
    { file: "test", role: "画风", strength: 0.4 },
    { file: "sunlight", role: "光影", strength: 0.25 },
  ]);
  assert.equal(withTriggers("Golden, hat", a, info), "Golden, hat, soft light");
  assert.deepEqual(
    propose(files, info, 0, true, [], ["sunlight"]).map((l) => l.file),
    ["Krea2-sunflower"],
  );
});
test("keep hand-tuned LoRA and ignore empty matches", () => {
  const known = [{ file: "kept", role: "画风", strength: 0.28 }];
  assert.deepEqual(propose(files, info, 0, false, known, []), known);
  assert.deepEqual(propose(files, info, 18, false, [], []), []);
  assert.equal(
    withTriggers("hat", [{ file: "test", strength: 0 }], info),
    "hat",
  );
});

const { Patches } = load("patch"),
  { writePNG, readPNG } = load("png");
function base(n = 0, w = 131, h = 71) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < rgba.length; i++)
    rgba[i] = (i * 137 + (i >> 2) + n) % 256;
  return { name: "layer", w, h, rgba };
}
test("exact RGBA including hidden colors at zero alpha", async () => {
  const src = base();
  src.rgba.set([255, 42, 73, 0, 194, 2, 197, 1]);
  const p = new Patches(src);
  p.add(base(9));
  p.paint(66, 15, 68, 61, 8, 1);
  p.commit();
  const result = await p.export();
  const output = await readPNG(result.blob);
  assert.ok(result.protected > 0 && result.changed > 0);
  assert.equal(result.changed, p.total);
  for (let i = 0; i < p.ids.length; i++) {
    const j = i * 4;
    assert.equal(output.rgba[j + 3], src.rgba[j + 3]);
    for (let k = j; k < j + 3; k++)
      assert.equal(output.rgba[k], p.sources[p.ids[i]].rgba[k]);
  }
});
test("edits cross tiles and undo exactly at the last edge", () => {
  const p = new Patches(base());
  p.add(base(1));
  p.add(base(2));
  p.paint(0, 0, 131, 71, 17, 1);
  p.commit();
  const prior = p.ids.slice();
  p.paint(131, 71, 93, 54, 12, 2);
  p.commit();
  const newer = p.ids.slice();
  assert.equal(p.ids.at(-1), 2);
  p.undo();
  assert.deepEqual(p.ids, prior);
  p.undo(true);
  assert.deepEqual(p.ids, newer);
  p.undo();
  p.paint(131, 71, 128, 67, 8, 0);
  p.commit();
  assert.equal(p.ids.at(-1), 0);
  assert.equal(p.undo(true), false);
  p.undo();
  p.undo();
  assert.equal(p.total, 0);
  assert.ok(!p.ids.some(Boolean));
});
test("unlocked alpha follows source, export ignores preview", async () => {
  const p = new Patches(base());
  p.add(base(3));
  p.paint(1, 1, 75, 44, 120, 1);
  p.commit();
  p.alpha = false;
  for (const view of ["来源图", "差异图", "候选图", "底图"])
    p.render(new Uint8ClampedArray(131 * 71 * 4), view, 1);
  const result = await p.export();
  assert.equal(result.protected, 0);
  assert.deepEqual((await readPNG(result.blob)).rgba, p.sources[1].rgba);
});
test("rejects mismatches, invalid layer and extra sources", () => {
  const p = new Patches(base());
  assert.throws(() => p.add(base(1, 130)));
  for (let i = 1; i <= 4; i++) p.add(base(i));
  assert.throws(() => p.add(base(5)));
  assert.throws(() => p.paint(1, 1, 2, 2, 3, 5));
});
test("PNG damaged IDAT fails before use", async () => {
  const s = base(),
    b = new Uint8Array(await (await writePNG(s.w, s.h, s.rgba)).arrayBuffer());
  b[55] ^= 16;
  await assert.rejects(readPNG(new Blob([b])), /校验/);
});
test("empty restored selection and bounded history", async () => {
  const p = new Patches(base());
  p.add(base(0));
  for (let i = 0; i < 100; i++) {
    p.paint(0, 0, 1, 1, 5, 1 - (i % 2));
    p.commit();
  }
  assert.equal(p.before.length, 80);
  assert.equal(p.total, 0);
  assert.equal((await p.export()).changed, 0);
});
