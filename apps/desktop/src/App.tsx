import type { AskStats, HabitEntry, HabitId, HistoryItem, LogHabitInput, TodayHabits } from "@done/contracts";
import { formatAmount, habits, presets, progress } from "@done/core";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { HabitRing } from "./components/HabitRing.tsx";
import { Toast, type ToastState } from "./components/Toast.tsx";
import { doneClient } from "./http.ts";
import { Hero } from "./main/Hero.tsx";
import { ShortcutField } from "./main/ShortcutField.tsx";
import { bindHotkey, isDesktopApp, notify, onTrayLogWater, prettyShortcut, setPanelShortcuts, showPanel } from "./native.ts";
import { copyText } from "./panel/bridge.ts";
import { Chip, HistoryList, Key, ResultView } from "./panel/views.tsx";
import { loadSettings, saveSettings, type Settings } from "./settings.ts";
import { applyTheme, useResolvedMode } from "./theme.ts";

type Page = "today" | "history" | "saved" | "settings";
type Status = "loading" | "online" | "offline" | "unset";

const pages: { id: Page; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "history", label: "History" },
  { id: "saved", label: "Saved" },
  { id: "settings", label: "Settings" },
];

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
  if (h < 5) return "Good night";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

function seconds(ms: number | null | undefined) {
  return ms == null ? "–" : `${(ms / 1000).toFixed(1)} s`;
}

function compact(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k` : String(n);
}

export function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [page, setPage] = useState<Page>(() => (loadSettings().token ? "today" : "settings"));
  const [status, setStatus] = useState<Status>(settings.token ? "loading" : "unset");
  const [error, setError] = useState("");
  const [data, setData] = useState<TodayHabits | null>(null);
  const [stats, setStats] = useState<AskStats | null>(null);
  const [recent, setRecent] = useState<HistoryItem[]>([]);
  const [toast, setToast] = useState<ToastState>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const mode = useResolvedMode(settings.mode);
  const client = useMemo(() => doneClient(settings.baseUrl, settings.token), [settings.baseUrl, settings.token]);

  useEffect(() => {
    applyTheme(settings.theme, mode);
    document.documentElement.dataset.mode = mode;
  }, [settings.theme, mode]);
  useEffect(() => saveSettings(settings), [settings]);
  useEffect(() => {
    if (isDesktopApp && !loadSettings().token) void import("@tauri-apps/api/window").then(({ getCurrentWindow }) => getCurrentWindow().show());
  }, []);

  const showToast = useCallback((text: string, undo?: () => void) => {
    window.clearTimeout(toastTimer.current);
    setToast({ id: Date.now(), text, undo });
    toastTimer.current = window.setTimeout(() => setToast(null), 4000);
  }, []);

  const refresh = useCallback(async () => {
    if (!settings.token) {
      setStatus("unset");
      return;
    }
    try {
      const [today, s, r] = await Promise.all([client.today(), client.askStats(), client.history({ limit: 5 })]);
      setData(today);
      setStats(s);
      setRecent(r);
      setStatus("online");
      setError("");
    } catch (e) {
      setStatus("offline");
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [client, settings.token]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const log = useCallback(
    async (habit: HabitId, amount: number, source: LogHabitInput["source"]) => {
      try {
        const result = await client.log({ habit, amount, source });
        setData(result.today);
        const after = result.today.totals.find((t) => t.habit === habit)!;
        const text = `${habits[habit].label} +${formatAmount(habit, amount)} · ${formatAmount(habit, after.total)} today`;
        showToast(text, async () => setData(await client.undo(result.entry.id)));
        if (source !== "desktop") await notify("Logged", text);
      } catch {
        showToast("Couldn't reach the Done server");
      }
    },
    [client, showToast],
  );

  const logRef = useRef(log);
  logRef.current = log;

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void bindHotkey(settings.hotkey, () => logRef.current("water", 250, "desktop-hotkey"))
      .then((fn) => (cleanup = fn))
      .catch(() => undefined);
    return () => cleanup?.();
  }, [settings.hotkey]);

  useEffect(() => {
    void setPanelShortcuts(settings.askHotkey, settings.fixHotkey).catch(() => undefined);
  }, [settings.askHotkey, settings.fixHotkey]);

  useEffect(() => {
    let cleanup: (() => void) | undefined;
    void onTrayLogWater(() => logRef.current("water", 250, "desktop-tray")).then((fn) => (cleanup = fn));
    return () => cleanup?.();
  }, []);

  const now = new Date();
  const totals = data?.totals ?? [];
  const left = totals.filter((t) => t.total < t.goal).length;

  return (
    <div className="app">
      <aside className="rail" data-tauri-drag-region>
        <p className="wordmark" data-tauri-drag-region>
          Done<i>.</i>
        </p>
        <nav aria-label="Main">
          {pages.map((p) => (
            <button key={p.id} type="button" className={`rail-link${page === p.id ? " active" : ""}`} aria-current={page === p.id ? "page" : undefined} onClick={() => setPage(p.id)}>
              <i />
              {p.label}
            </button>
          ))}
        </nav>
        <div className="rail-foot">
          <button type="button" className="rail-hint" onClick={() => void showPanel()}>
            Ask Done <Key>{prettyShortcut(settings.askHotkey)}</Key>
          </button>
          <span className="rail-hint">
            Fix selection <Key>{prettyShortcut(settings.fixHotkey)}</Key>
          </span>
          <span className={`status status-${status}`}>
            <i />
            {status === "online" ? "Server online" : status === "loading" ? "Connecting…" : status === "unset" ? "Not connected" : "Server offline"}
          </span>
        </div>
      </aside>

      <main className="main" key={page}>
        {page === "today" && (
          <>
            <Hero
              title={greeting(now)}
              now={now}
              subtitle={`${now.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${data ? ` · ${left === 0 ? "every habit done" : `${left} habit${left === 1 ? "" : "s"} left`}` : ""}`}
            />
            {status !== "online" && status !== "loading" && (
              <div className="card banner">
                <p>
                  <b>{status === "unset" ? "Connect Done to your server." : "Can't reach the Done server."}</b>{" "}
                  {status === "unset" ? "Add the server address and access token to start." : error}
                </p>
                <button type="button" className="btn primary" onClick={() => setPage("settings")}>
                  {status === "unset" ? "Connect" : "Check connection"}
                </button>
              </div>
            )}
            <div className="grid">
              <section className="card ask-card">
                <h2>Ask Done</h2>
                <button type="button" className="ask-launch" onClick={() => void showPanel()}>
                  <span>Ask, translate, or look up a word…</span>
                  <Key>{prettyShortcut(settings.askHotkey)}</Key>
                </button>
                <p className="secondary">
                  Select text anywhere and press <Key>{prettyShortcut(settings.fixHotkey)}</Key> to fix or translate it.
                </p>
                {recent.length > 0 && (
                  <>
                    <h3 className="eyebrow">Recent</h3>
                    <HistoryList items={recent} active={-1} onPick={() => setPage("history")} />
                  </>
                )}
              </section>

              <div className="col">
                <section className="card">
                  <h2>Today's use</h2>
                  <div className="stats">
                    <div className="stat">
                      <b>{stats?.today.questions ?? "–"}</b>
                      <span>questions</span>
                    </div>
                    <div className="stat">
                      <b>{seconds(stats?.today.avgTotalMs)}</b>
                      <span>avg answer</span>
                    </div>
                    <div className="stat">
                      <b>{stats ? compact(stats.today.tokens) : "–"}</b>
                      <span>tokens</span>
                    </div>
                  </div>
                  {stats?.plan?.weekly && (
                    <div className="limit">
                      <div className="limit-head">
                        <span>ChatGPT {stats.plan.planType ?? ""} weekly limit</span>
                        <b>{stats.plan.weekly.usedPercent}%</b>
                      </div>
                      <div className="track">
                        <i style={{ width: `${Math.min(stats.plan.weekly.usedPercent, 100)}%` }} />
                      </div>
                    </div>
                  )}
                </section>

                <section className="card">
                  <div className="card-head">
                    <h2>Habits</h2>
                    <span className="muted">tap to log</span>
                  </div>
                  <div className="rings">
                    {totals.map((t) => (
                      <button key={t.habit} type="button" className="ring-btn" onClick={() => log(t.habit, habits[t.habit].step, "desktop")}>
                        <HabitRing habit={t.habit} size="sm" value={progress(t)} label={habits[t.habit].label} detail={formatAmount(t.habit, t.total)} />
                        <span className="ring-label">{habits[t.habit].label}</span>
                        <span className="ring-step">+{formatAmount(t.habit, habits[t.habit].step)}</span>
                      </button>
                    ))}
                    {totals.length === 0 && <p className="empty">Your water, sleep, meals and movement show up here.</p>}
                  </div>
                </section>
              </div>

              <section className="card log">
                <div className="card-head">
                  <h2>Today's log</h2>
                  <span className="muted">{data?.entries.length ?? 0} entries</span>
                </div>
                {data && data.entries.length === 0 && <p className="empty">Nothing logged yet. Your first glass of water goes here.</p>}
                <ul>
                  {data?.entries.map((entry: HabitEntry) => (
                    <li key={entry.id}>
                      <span className="swatch-dot" style={{ background: `var(--${entry.habit})` }} />
                      <span className="entry-text">
                        {habits[entry.habit].label} +{formatAmount(entry.habit, entry.amount)}
                      </span>
                      <Chip>{sourceLabels[entry.source] ?? entry.source}</Chip>
                      <time>{new Date(entry.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
                      <button type="button" className="remove" aria-label="Remove entry" onClick={async () => setData(await client.undo(entry.id))}>
                        ×
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </>
        )}

        {(page === "history" || page === "saved") && <Library client={client} saved={page === "saved"} online={status === "online"} onToast={(t) => showToast(t)} />}

        {page === "settings" && <SettingsPage settings={settings} setSettings={setSettings} onTested={refresh} />}
      </main>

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

function Library({ client, saved, online, onToast }: { client: ReturnType<typeof doneClient>; saved: boolean; online: boolean; onToast: (text: string) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [picked, setPicked] = useState<HistoryItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let live = true;
    const t = window.setTimeout(async () => {
      try {
        const list = await client.history({ q: q || undefined, saved, limit: 100 });
        if (!live) return;
        setItems(list);
        setPicked((p) => (p ? (list.find((i) => i.id === p.id) ?? list[0] ?? null) : (list[0] ?? null)));
      } catch {
        if (live) setItems([]);
      } finally {
        if (live) setLoading(false);
      }
    }, 150);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [client, q, saved]);

  const toggleSaved = async (item: HistoryItem) => {
    const updated = await client.setSaved(item.id, !item.saved).catch(() => null);
    if (!updated) return;
    onToast(updated.saved ? "Saved" : "Removed from saved");
    setItems((list) => (saved && !updated.saved ? list.filter((i) => i.id !== updated.id) : list.map((i) => (i.id === updated.id ? updated : i))));
    setPicked(saved && !updated.saved ? null : updated);
  };

  return (
    <div className="library">
      <header className="page-head">
        <h1>
          {saved ? "Saved" : "History"}
          <i>.</i>
        </h1>
        <p>{saved ? "Words and expressions you kept. Save one from the panel with ⌘S." : "Everything you asked Done, newest first."}</p>
      </header>
      <div className="library-body">
        <div className="card list-card">
          <input className="search" placeholder={saved ? "Search saved…" : "Search history…"} value={q} onChange={(e) => setQ(e.target.value)} />
          {!online && <p className="empty">Connect to the server to see this.</p>}
          {online && !loading && <HistoryList items={items} active={picked ? items.findIndex((i) => i.id === picked.id) : -1} onPick={setPicked} />}
        </div>
        <div className="card detail-card">
          {picked ? (
            <>
              <div className="card-head">
                <p className="question">{picked.mode === "fix" && picked.selection ? picked.selection : picked.input}</p>
                <button type="button" className={`btn${picked.saved ? "" : " primary"}`} onClick={() => void toggleSaved(picked)}>
                  {picked.saved ? "Saved ★" : "Save"}
                </button>
              </div>
              {picked.result ? <ResultView result={picked.result} onCopy={(t) => void copyText(t).then(() => onToast("Copied"))} /> : <p className="empty">This one didn't finish.</p>}
              {picked.metrics && (
                <p className="meta-line">
                  Codex · first word {seconds(picked.metrics.firstTokenMs)} · {seconds(picked.metrics.totalMs)} · {compact(picked.metrics.inputTokens + picked.metrics.outputTokens)} tokens
                </p>
              )}
            </>
          ) : (
            <p className="empty">{saved ? "Nothing saved yet. In the panel, look up a word and press ⌘S." : "Pick something on the left."}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function SettingsPage({
  settings,
  setSettings,
  onTested,
}: {
  settings: Settings;
  setSettings: (s: Settings) => void;
  onTested: () => void;
}) {
  const [draft, setDraft] = useState({ baseUrl: settings.baseUrl, token: settings.token });
  const [test, setTest] = useState<{ state: "idle" | "testing" | "ok" | "fail"; text: string }>({ state: "idle", text: "" });
  const activePreset = "preset" in settings.theme ? settings.theme.preset : "custom";
  const themeOptions = [{ id: "meadow", label: "Meadow", swatch: "#9fd27a" }, ...presets.map((p) => ({ id: p.id, label: p.label, swatch: `oklch(0.72 ${p.chroma} ${p.hue})` }))];

  const connect = async () => {
    setTest({ state: "testing", text: "Checking…" });
    const candidate = doneClient(draft.baseUrl.trim(), draft.token.trim());
    try {
      const s = await candidate.askStats();
      setSettings({ ...settings, baseUrl: draft.baseUrl.trim(), token: draft.token.trim() });
      setTest({ state: "ok", text: `Connected. Codex is ${s.engine.ready ? "ready" : "starting"}${s.plan?.planType ? `, ChatGPT ${s.plan.planType}` : ""}.` });
      onTested();
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setTest({ state: "fail", text: /401|token/i.test(message) ? "The server answered, but the token is wrong." : `Couldn't reach ${draft.baseUrl}. Is Tailscale on? (${message})` });
    }
  };

  const changeShortcut = (key: "askHotkey" | "fixHotkey" | "hotkey") => async (accelerator: string) => {
    const next = { ...settings, [key]: accelerator };
    if (key === "hotkey") {
      setSettings(next);
      return null;
    }
    try {
      await setPanelShortcuts(next.askHotkey, next.fixHotkey);
      setSettings(next);
      return null;
    } catch (e) {
      return typeof e === "string" ? e : e instanceof Error ? e.message : "That shortcut didn't work.";
    }
  };

  return (
    <div className="settings">
      <header className="page-head">
        <h1>
          Settings<i>.</i>
        </h1>
        <p>Changes save as you make them.</p>
      </header>

      <section className="card">
        <h2>Server</h2>
        <p className="secondary">Done runs on your VM. Use its Tailscale address, for example http://your-vm:4310, and the access token from the server.</p>
        <label className="field">
          <span>Server address</span>
          <input value={draft.baseUrl} onChange={(e) => setDraft({ ...draft, baseUrl: e.target.value })} placeholder="http://your-vm:4310" spellCheck={false} />
        </label>
        <label className="field">
          <span>Access token</span>
          <input type="password" value={draft.token} onChange={(e) => setDraft({ ...draft, token: e.target.value })} placeholder="Paste the token" spellCheck={false} />
        </label>
        <div className="row">
          <button type="button" className="btn primary" onClick={() => void connect()} disabled={test.state === "testing"}>
            {test.state === "testing" ? "Connecting…" : "Connect"}
          </button>
          {test.text && <span className={`test test-${test.state}`}>{test.text}</span>}
        </div>
      </section>

      <section className="card">
        <h2>Shortcuts</h2>
        <p className="secondary">Click a shortcut, then press the new keys. Esc cancels.</p>
        <ShortcutField label="Ask Done" hint="Opens the panel in the middle of the screen." value={settings.askHotkey} onChange={changeShortcut("askHotkey")} />
        <ShortcutField label="Fix or translate selection" hint="Copies the selected text, then opens the panel with it." value={settings.fixHotkey} onChange={changeShortcut("fixHotkey")} />
        <ShortcutField label="Log 250 ml of water" hint="Works from any app." value={settings.hotkey} onChange={changeShortcut("hotkey")} />
        {!isDesktopApp && <p className="empty">Shortcuts work in the Mac app.</p>}
      </section>

      <section className="card">
        <h2>Appearance</h2>
        <div className="swatches">
          {themeOptions.map((p) => (
            <button key={p.id} type="button" className={`swatch${activePreset === p.id ? " on" : ""}`} onClick={() => setSettings({ ...settings, theme: { preset: p.id } })}>
              <i style={{ background: p.swatch }} />
              {p.label}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Custom accent</span>
          <input
            type="range"
            min={0}
            max={360}
            aria-label="Custom accent hue"
            value={"hue" in settings.theme ? settings.theme.hue : 120}
            onChange={(e) => setSettings({ ...settings, theme: { hue: Number(e.target.value) } })}
          />
        </label>
        <div className="segmented">
          {(["system", "dark", "light"] as const).map((m) => (
            <button key={m} type="button" className={settings.mode === m ? "on" : ""} onClick={() => setSettings({ ...settings, mode: m })}>
              {m[0]!.toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </section>
    </div>
  );
}
