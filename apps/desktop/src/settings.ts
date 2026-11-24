import type { ThemeChoice } from "@done/core";

export type Settings = {
  baseUrl: string;
  token: string;
  theme: ThemeChoice;
  mode: "system" | "dark" | "light";
  hotkey: string;
};

const key = "done.settings";

export const defaults: Settings = {
  baseUrl: import.meta.env.VITE_DONE_API ?? "http://127.0.0.1:4310",
  token: import.meta.env.VITE_DONE_TOKEN ?? "",
  theme: { preset: "forest" },
  mode: "system",
  hotkey: "CommandOrControl+Shift+D",
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(key);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

export function saveSettings(settings: Settings) {
  try {
    localStorage.setItem(key, JSON.stringify(settings));
  } catch {}
}
