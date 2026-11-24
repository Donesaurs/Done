import { resolveTheme, themeToCssVariables, type Mode, type ThemeChoice } from "@done/core";
import { useEffect, useState } from "react";

export function useResolvedMode(preference: "system" | Mode): Mode {
  const query = typeof window !== "undefined" ? window.matchMedia("(prefers-color-scheme: light)") : null;
  const [system, setSystem] = useState<Mode>(query?.matches ? "light" : "dark");
  useEffect(() => {
    if (!query) return;
    const update = () => setSystem(query.matches ? "light" : "dark");
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return preference === "system" ? system : preference;
}

export function applyTheme(choice: ThemeChoice, mode: Mode) {
  const roles = resolveTheme(choice, mode);
  let style = document.getElementById("done-theme") as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement("style");
    style.id = "done-theme";
    document.head.appendChild(style);
  }
  style.textContent = `:root {\n${themeToCssVariables(roles)}\ncolor-scheme: ${mode};\n}`;
}
