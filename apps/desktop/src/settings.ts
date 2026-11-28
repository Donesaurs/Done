import type { ThemeChoice } from "@done/core";

export type Settings = {
  baseUrl: string;
  token: string;
  theme: ThemeChoice;
  mode: "system" | "dark" | "light";
  hotkey: string;
  askHotkey: string;
  fixHotkey: string;
};

const key = "done.settings";

export const defaults: Settings = {
  baseUrl: import.meta.env.VITE_DONE_API ?? "http://127.0.0.1:4310",
  token: import.meta.env.VITE_DONE_TOKEN ?? "",
  theme: { preset: "meadow" },
  mode: "system",
  hotkey: "CommandOrControl+Shift+D",
  askHotkey: "Alt+Space",
  fixHotkey: "Alt+Shift+Space",
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<Settings>;
    const theme: Settings["theme"] = saved.theme && "preset" in saved.theme && saved.theme.preset === "forest" ? defaults.theme : (saved.theme ?? defaults.theme);
    return { ...defaults, ...saved, theme };
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {}
}
