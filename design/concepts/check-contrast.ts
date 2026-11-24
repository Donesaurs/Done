import { readFileSync } from "node:fs";
import { contrast } from "../../packages/core/src/theme.ts";

type Palette = Record<string, string>;
type Concepts = Record<string, { label: string; dark: Palette; light: Palette }>;

const source = process.argv[2] ?? new URL("./index.html", import.meta.url).pathname;
const text = readFileSync(source, "utf8");
const match = text.match(/<script type="application\/json" id="palettes">([\s\S]*?)<\/script>/);
const concepts: Concepts = JSON.parse(match ? match[1]! : text);

function mix(fg: string, alpha: number, bg: string) {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return (
    "#" +
    [0, 1, 2]
      .map((i) => Math.round(ch(fg, i) * alpha + ch(bg, i) * (1 - alpha)).toString(16).padStart(2, "0"))
      .join("")
  );
}

const textRoles = ["text.primary", "text.secondary", "text.muted"];
const backgrounds = ["bg.canvas", "bg.surface", "bg.raised"];

type Row = { concept: string; mode: string; fg: string; bg: string; ratio: number; min: number };
const rows: Row[] = [];

for (const [id, concept] of Object.entries(concepts)) {
  for (const mode of ["dark", "light"] as const) {
    const p = { ...concept[mode] };
    const surfaces: [string, string][] = backgrounds.map((b) => [b, p[b]!]);
    if (p["glass.alpha"]) {
      const alpha = Number(p["glass.alpha"]);
      for (const extreme of ["backdrop.light", "backdrop.dark"]) {
        if (p[extreme]) surfaces.push([`glass over ${extreme}`, mix(p["bg.surface"]!, alpha, p[extreme]!)]);
      }
    }
    for (const role of textRoles) {
      for (const [name, bg] of surfaces) {
        rows.push({ concept: id, mode, fg: role, bg: name, ratio: contrast(p[role]!, bg), min: 4.5 });
      }
    }
    const extra: [string, string, number][] = [
      ["text.on-accent", "accent.fill", 4.5],
      ["accent.text", "bg.surface", 4.5],
      ["accent.text", "bg.canvas", 4.5],
      ["text.on-celebrate", "accent.celebrate", 4.5],
      ["hero.text", "hero.bg", 4.5],
      ["hero.muted", "hero.bg", 4.5],
      ["area.habits.text", "area.habits", 4.5],
      ["area.study.text", "area.study", 4.5],
      ["area.work.text", "area.work", 4.5],
    ];
    for (const [fg, bg, min] of extra) {
      if (p[fg] && p[bg]) rows.push({ concept: id, mode, fg, bg, ratio: contrast(p[fg]!, p[bg]!), min });
    }
    for (const habit of ["water", "sleep", "meals", "move", "study"]) {
      rows.push({ concept: id, mode, fg: `habit.${habit} (graphic)`, bg: "bg.surface", ratio: contrast(p[`habit.${habit}`]!, p["bg.surface"]!), min: 3 });
    }
  }
}

const failing = rows.filter((r) => r.ratio < r.min);
const verbose = process.argv.includes("--all");
for (const r of verbose ? rows : failing) {
  console.log(`${r.ratio < r.min ? "FAIL" : "ok  "} ${r.concept.padEnd(10)} ${r.mode.padEnd(5)} ${r.fg.padEnd(26)} on ${r.bg.padEnd(26)} ${r.ratio.toFixed(2)} (min ${r.min})`);
}
const lowest = (filter: (r: Row) => boolean) => Math.min(...rows.filter(filter).map((r) => r.ratio)).toFixed(2);
for (const id of Object.keys(concepts)) {
  for (const mode of ["dark", "light"]) {
    console.log(`${id} ${mode}: lowest text pair ${lowest((r) => r.concept === id && r.mode === mode && r.min === 4.5)}, lowest habit graphic ${lowest((r) => r.concept === id && r.mode === mode && r.min === 3)}`);
  }
}
console.log(`${rows.length} pairs checked, ${failing.length} failing`);
process.exit(failing.length ? 1 : 0);
