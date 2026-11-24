import { createClient } from "@done/api-client";
import type { HabitEntry, HabitId, LogHabitInput, TodayHabits } from "@done/contracts";
import { formatAmount, habits, presets, progress } from "@done/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "./components/Button.tsx";
import { HabitRing } from "./components/HabitRing.tsx";
import { Toast, type ToastState } from "./components/Toast.tsx";
import mascot from "./mascot.png";
import { bindHotkey, isDesktopApp, notify, onTrayLogWater } from "./native.ts";
import { loadSettings, saveSettings, type Settings } from "./settings.ts";
import { applyTheme, useResolvedMode } from "./theme.ts";

type Status = "loading" | "online" | "offline";

const sourceLabels: Record<string, string> = {
  desktop: "Mac",
  "desktop-hotkey": "Hotkey",
  "desktop-tray": "Menu bar",
  mobile: "Phone",
  "mobile-widget": "Widget",
  assistant: "Assistant",
};

function greeting(date: Date) {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function hotkeyLabel(accelerator: string) {
  const mac = navigator.platform.toLowerCase().includes("mac");
  return accelerator
    .replace("CommandOrControl", mac ? "⌘" : "Ctrl")
    .replace("Shift", mac ? "⇧" : "Shift")
    .replace("Alt", mac ? "⌥" : "Alt")
    .split("+")
    .join(mac ? "" : "+");
}

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [data, setData] = useState<TodayHabits | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState("");
  const [toast, setToast] = useState<ToastState>(null);
  const [cheer, setCheer] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);
  const mode = useResolvedMode(settings.mode);

  const client = useMemo(() => createClient({ baseUrl: settings.baseUrl, token: settings.token }), [settings.baseUrl, settings.token]);

  useEffect(() => applyTheme(settings.theme, mode), [settings.theme, mode]);
  useEffect(() => saveSettings(settings), [settings]);

  const refresh = useCallback(async () => {
    try {
      setData(await client.today());
      setStatus("online");
      setError("");
    } catch (e) {
      setStatus("offline");
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const showToast = useCallback((text: string, undo?: () => void) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const log = useCallback(
    async (habit: HabitId, amount: number, source: LogHabitInput["source"]) => {
      try {
        const before = data?.totals.find((t) => t.habit === habit);
        const result = await client.log({ habit, amount, source });
        setData(result.today);
        setStatus("online");
        const after = result.today.totals.find((t) => t.habit === habit)!;
        const reached = !!before && before.total < before.goal && after.total >= after.goal;
        const text = `${habits[habit].label} +${formatAmount(habit, amount)} · ${formatAmount(habit, after.total)} today`;
        if (reached) {
          setCheer(`${habits[habit].label} goal reached!`);
          window.setTimeout(() => setCheer(""), 2400);
        }
        showToast(text, async () => setData(await client.undo(result.entry.id)));
        if (source !== "desktop") await notify(reached ? "Goal reached" : "Logged", text);
      } catch (e) {
        setStatus("offline");
        const message = e instanceof Error ? e.message : String(e);
        setError(message);
        showToast("Couldn't reach the Done server");
        if (source !== "desktop") await notify("Not logged", "Couldn't reach the Done server");
      }
    },
    [client, data, showToast],
  );

  const logRef = useRef(log);
  logRef.current = log;

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void bindHotkey(settings.hotkey, () => logRef.current("water", 250, "desktop-hotkey")).then((fn) => (cleanup = fn));
    return () => cleanup?.();
  }, [settings.hotkey]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void onTrayLogWater(() => logRef.current("water", 250, "desktop-tray")).then((fn) => (cleanup = fn));
    return () => cleanup?.();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "w") void log("water", 250, "desktop");
      if (e.key === ",") setSettingsOpen((open) => !open);
      if (e.key === "Escape") setSettingsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [log]);

  const totals = data?.totals ?? [];
  const water = totals.find((t) => t.habit === "water");
  const others = totals.filter((t) => t.habit !== "water");
  const now = new Date();
  const activePreset = "preset" in settings.theme ? settings.theme.preset : "custom";

  return (
    <div className="app">
      <aside className="rail" data-tauri-drag-region>
        <img className="rail-mark" src={mascot} alt="Done." />
        <nav aria-label="Main">
          <a className="rail-link active" href="#today" aria-current="page">Today</a>
          <span className="rail-link soon" title="Coming in Phase 2">Habits</span>
          <span className="rail-link soon" title="Coming in Phase 4">Study</span>
          <span className="rail-link soon" title="Coming in Phase 5">Work</span>
        </nav>
        <button type="button" className="rail-link rail-settings" onClick={() => setSettingsOpen(true)}>
          Settings
        </button>
      </aside>

      <main className="main">
        <header className="top" data-tauri-drag-region>
          <img className={`avatar${cheer ? " hop" : ""}`} src={mascot} alt="" />
          <div>
            <p className="date">{now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
            <h1>{greeting(now)}</h1>
          </div>
          {cheer && <p className="bubble">{cheer}</p>}
          <span className={`pill pill-${status}`}>{status === "online" ? "Server online" : status === "loading" ? "Connecting" : "Server offline"}</span>
        </header>

        {status === "offline" && (
          <div className="card banner">
            <p>
              <b>Can't reach the Done server</b> at <code>{settings.baseUrl}</code>. {error}
            </p>
            <Button tone="secondary" onClick={() => setSettingsOpen(true)}>
              Check settings
            </Button>
          </div>
        )}

        <div className="grid">
          <section className="card water" aria-labelledby="water-title">
            <div className="card-head">
              <h2 id="water-title">Water</h2>
              <span className="muted">Goal {formatAmount("water", habits.water.goal)}</span>
            </div>
            <div className="water-body">
              <HabitRing habit="water" size="lg" value={water ? progress(water) : 0} label="today" detail={formatAmount("water", water?.total ?? 0)} />
              <div className="water-actions">
                <Button tone="primary" onClick={() => log("water", 250, "desktop")}>
                  +250 ml
                </Button>
                <Button onClick={() => log("water", 500, "desktop")}>+500 ml</Button>
                <p className="hint">
                  Press <kbd>W</kbd> here, or <kbd>{hotkeyLabel(settings.hotkey)}</kbd> anywhere{isDesktopApp ? "" : " in the desktop app"}.
                </p>
              </div>
            </div>
          </section>

          <section className="card" aria-labelledby="habits-title">
            <div className="card-head">
              <h2 id="habits-title">Habits</h2>
              <span className="muted">tap to log</span>
            </div>
            <div className="small-rings">
              {others.map((t) => (
                <button key={t.habit} type="button" className="small-ring" onClick={() => log(t.habit, habits[t.habit].step, "desktop")}>
                  <HabitRing habit={t.habit} size="sm" value={progress(t)} label={habits[t.habit].label} detail={formatAmount(t.habit, t.total)} />
                  <span className="small-label">{habits[t.habit].label}</span>
                  <span className="small-step">+{formatAmount(t.habit, habits[t.habit].step)}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card log" aria-labelledby="log-title">
            <div className="card-head">
              <h2 id="log-title">Today's log</h2>
              <span className="muted">{data?.entries.length ?? 0} entries</span>
            </div>
            {data && data.entries.length === 0 && <p className="empty">Nothing logged yet. Your first glass of water goes here.</p>}
            <ul>
              {data?.entries.map((entry: HabitEntry) => (
                <li key={entry.id}>
                  <span className="dot" style={{ background: `var(--${entry.habit})` }} />
                  <span className="entry-text">
                    {habits[entry.habit].label} +{formatAmount(entry.habit, entry.amount)}
                  </span>
                  <span className="chip">{sourceLabels[entry.source] ?? entry.source}</span>
                  <time>{new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                  <button type="button" className="remove" aria-label="Remove entry" onClick={async () => setData(await client.undo(entry.id))}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </main>

      <div className={`scrim${settingsOpen ? " show" : ""}`} onClick={() => setSettingsOpen(false)} />
      <aside className={`sheet${settingsOpen ? " show" : ""}`} aria-hidden={!settingsOpen} aria-label="Settings">
        <div className="card-head">
          <h2>Settings</h2>
          <Button tone="quiet" onClick={() => setSettingsOpen(false)}>
            Close
          </Button>
        </div>
        <label className="field">
          <span>Server address</span>
          <input id="base-url" value={settings.baseUrl} onChange={(e) => setSettings({ ...settings, baseUrl: e.target.value })} />
        </label>
        <label className="field">
          <span>Access token</span>
          <input id="token" type="password" value={settings.token} onChange={(e) => setSettings({ ...settings, token: e.target.value })} />
        </label>
        <label className="field">
          <span>Quick log hotkey</span>
          <input id="hotkey" value={settings.hotkey} onChange={(e) => setSettings({ ...settings, hotkey: e.target.value })} />
        </label>
        <div className="field">
          <span>Theme</span>
          <div className="swatches">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`swatch${activePreset === p.id ? " on" : ""}`}
                onClick={() => setSettings({ ...settings, theme: { preset: p.id } })}
              >
                <i style={{ background: `oklch(0.72 ${p.chroma} ${p.hue})` }} />
                {p.label}
              </button>
            ))}
          </div>
          <input
            id="hue"
            type="range"
            min={0}
            max={360}
            aria-label="Custom accent hue"
            value={"hue" in settings.theme ? settings.theme.hue : 160}
            onChange={(e) => setSettings({ ...settings, theme: { hue: Number(e.target.value) } })}
          />
        </div>
        <div className="field">
          <span>Appearance</span>
          <div className="segmented">
            {(["system", "dark", "light"] as const).map((m) => (
              <button key={m} type="button" className={settings.mode === m ? "on" : ""} onClick={() => setSettings({ ...settings, mode: m })}>
                {m[0]!.toUpperCase() + m.slice(1)}
              </button>
            ))}
          </div>
        </div>
      </aside>

      <Toast
        toast={toast}
        onUndo={() => {
          toast?.undo?.();
          setToast(null);
        }}
      />
    </div>
  );
}
