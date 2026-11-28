import { forest } from "@done/tokens";
import { meadow } from "./meadow.ts";
import { forestRoles, generateTheme, presets, type Mode, type ThemeRoles, type ThemeSeed } from "./theme.ts";

export type ThemeChoice = { preset: string } | { hue: number };

export function resolveTheme(choice: ThemeChoice, mode: Mode): ThemeRoles {
  if ("preset" in choice) {
    if (choice.preset === "meadow") return meadow[mode];
    if (choice.preset === "forest") return forestRoles(forest[mode]);
    const seed = presets.find((p) => p.id === choice.preset) ?? presets[0]!;
    return generateTheme(seed, mode);
  }
  const seed: Pick<ThemeSeed, "hue" | "chroma"> = { hue: choice.hue, chroma: 0.14 };
  return generateTheme(seed, mode);
}

export function themeToCssVariables(roles: ThemeRoles) {
  return Object.entries(roles)
    .map(([key, value]) => `--${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}: ${value};`)
    .join("\n");
}
