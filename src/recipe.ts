export type LibraryHints = Record<
  string,
  {
    base: string;
    title: string;
    words: string[];
    tags: string[];
    effect?: string;
    preview?: boolean;
  }
>;
export type Layer = { file: string; role: string; strength: number };
export const roles = ["角色", "画风", "光影"];
export const kreaRoles = [...roles, "叠加 4", "叠加 5", "叠加 6", "叠加 7", "叠加 8"];
export function slots(layers:Layer[]){
  const n=Math.max(8,...layers.map(l=>Number(l.role.split(" ")[1])||0));
  return Array.from({length: Math.min(n,64)},(_,i)=>kreaRoles[i]||"叠加 "+(i+1));
}
export const weights = [0.85, 0.4, 0.25];
const hints = [
  "sunflower|aurora|backlight|向日葵|逆光",
  "tea|classic|午茶|宫廷",
  "neon|cyber|霓虹",
  "snow|winter|雪",
  "spotlight|stage|聚光",
  "forest|dappled|林间",
  "cel|赛璐璐",
  "retro|90s|复古",
  "portrait|立绘",
  "pastel|柔彩",
  "mecha|机甲",
  "manga|comic|漫画",
  "watercolor|水彩",
  "impasto|oil.?paint|厚涂|油画",
  "sketch|pencil|素描",
  "ink|水墨",
  "woodblock|版画",
  "crayon|彩铅",
  "fantasy|幻想",
  "scenery|street|街景",
  "cinema|film|电影",
  "pixel|像素",
  "paper.?cut|剪纸",
  "glass|玻璃",
];

export function description(file: string, info: LibraryHints) {
  const d = info[file];
  return [file, d?.title, d?.effect, ...(d?.tags || []), ...(d?.words || [])].join(" ");
}
export function compatible(file: string, info: LibraryHints, krea: boolean) {
  const family = [info[file]?.base, file].join(" ");
  return krea
    ? !/illustrious|sd[ _-]?xl|stable-diffusion-xl|光辉|pony|sd[ _-]?1\.|flux/i.test(family)
    : !/krea[ _-]?2|nijisis|sd[ _-]?1\.|flux/i.test(family);
}
export function match(file: string, info: LibraryHints, look: number) {
  return (
    !!hints[look] && new RegExp(hints[look], "i").test(description(file, info))
  );
}
// Recommendations are deliberately conservative. Never infer identity, replace
// user choices, or propose adapters with no indication of the base family.
export function propose(
  files: string[],
  info: LibraryHints,
  look: number,
  krea: boolean,
  current: Layer[],
  tags: string[],
) {
  const result = current.map((l) => ({ ...l }));
  const labels = new Set(tags.map((t) => t.toLowerCase().trim()));
  const best = new Map<number, { file: string; score: number }>();
  for (const file of files) {
    const known = info[file]?.base || file;
    if (
      !compatible(file, info, krea) ||
      !(krea ? /krea[ _-]?2/i : /illustrious|sd[ _-]?xl|光辉/i).test(known)
    )
      continue;
    const s = description(file, info);
    if (
      /character|角色|人物|cosplay|personage/i.test(s) ||
      current.some((l) => l.file === file)
    )
      continue;
    const role =
      /lighting|light[ _-]?ing|backlight|sunlight|chiaroscuro|光影|光线|逆光|日光/i.test(
        s,
      )
        ? 2
        : 1;
    if (current.some((l) => l.role === roles[role])) continue;
    const related =
      info[file]?.tags?.filter(
        (t) =>
          labels.has(t.toLowerCase().replaceAll("_", " ")) &&
          /watercolor|oil painting|lineart|pixel art|sketch|light|sunset|neon|monochrome|film grain|fog|reflection|snow|shadow|candle|ink|traditional media|glow|pastel/i.test(
            t,
          ),
      ).length || 0;
    const score = (match(file, info, look) ? 4 : 0) + Math.min(3, related);
    if (score > (best.get(role)?.score || 0)) best.set(role, { file, score });
  }
  for (const [i, v] of best)
    result.push({ role: roles[i], strength: weights[i], file: v.file });
  const order = slots(result);
  return result.sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role));
}
export function withTriggers(
  draft: string,
  layers: Layer[],
  info: LibraryHints,
) {
  const seen = new Set(draft.split(/[,，]/).map((x) => x.trim().toLowerCase()));
  const add: string[] = [];
  for (const l of layers) {
    const first = l.strength > 0 ? info[l.file]?.words?.[0] : "";
    if (first && !seen.has(first.toLowerCase())) {
      add.push(first);
      seen.add(first.toLowerCase());
    }
  }
  return [draft.trim(), ...add].filter(Boolean).join(", ");
}
