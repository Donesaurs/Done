import { expect, test } from "bun:test";
import { failingPairs, generateTheme, oklchToHex, presets } from "./theme.ts";
import { formatAmount, totalsFor } from "./habits.ts";
import { resolveMascotState } from "./mascot.ts";

test("oklch converts known colors", () => {
  expect(oklchToHex(1, 0, 0)).toBe("#ffffff");
  expect(oklchToHex(0, 0, 0)).toBe("#000000");
});

test("every preset passes AA contrast in both modes", () => {
  for (const preset of presets) {
    for (const mode of ["dark", "light"] as const) {
      expect({ preset: preset.id, mode, failing: failingPairs(generateTheme(preset, mode)) }).toEqual({ preset: preset.id, mode, failing: [] });
    }
  }
});

test("every hue passes AA contrast in both modes", () => {
  for (let hue = 0; hue < 360; hue += 15) {
    for (const mode of ["dark", "light"] as const) {
      expect({ hue, mode, failing: failingPairs(generateTheme({ hue, chroma: 0.15 }, mode)) }).toEqual({ hue, mode, failing: [] });
    }
  }
});

test("habit totals and formatting", () => {
  const totals = totalsFor([
    { id: "1", habit: "water", amount: 250, source: "desktop", at: 0 },
    { id: "2", habit: "water", amount: 1000, source: "desktop", at: 0 },
  ]);
  expect(totals.find((t) => t.habit === "water")?.total).toBe(1250);
  expect(formatAmount("water", 1250)).toBe("1.25 L");
  expect(formatAmount("sleep", 430)).toBe("7h 10");
});

test("mascot falls back to available states", () => {
  expect(resolveMascotState(["idle", "cheer"], "celebrate")).toBe("cheer");
  expect(resolveMascotState(["idle"], "nudge")).toBe("idle");
});

import { meadow } from "./meadow.ts";

test("meadow meets AA in both modes", () => {
  expect(failingPairs(meadow.dark)).toEqual([]);
  expect(failingPairs(meadow.light)).toEqual([]);
});
