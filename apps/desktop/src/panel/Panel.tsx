import { createClient } from "@done/api-client";
import type { AskEvent, AskMetrics, AskMode, AskResult, FixTone, HistoryItem } from "@done/contracts";
import { detectMode } from "@done/core";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import mascot from "../mascot.png";
import { loadSettings } from "../settings.ts";
import { applyTheme, useResolvedMode } from "../theme.ts";
import { copyText, fitWindow, hidePanel, onPanelOpen, openMain, replaceSelection, setTrayStatus, type OpenPayload } from "./bridge.ts";
import { parsePartialJson } from "./partial-json.ts";
import { AskView, Chip, FixView, HistoryList, Key, SayView, TranslateView, WordView } from "./views.tsx";

type Run = {
  id: string | null;
  mode: AskMode;
  question: string;
  raw: string;
  result: AskResult | null;
  metrics: AskMetrics | null;
  error: string | null;
  streaming: boolean;
  saved: boolean;
};

type Selection = { text: string; app: string | null } | null;

const tabs: { mode: AskMode; label: string }[] = [
  { mode: "ask", label: "Ask" },
  { mode: "translate", label: "Translate" },
  { mode: "word", label: "Word" },
  { mode: "fix", label: "Fix" },
];

const suggestions = ["tr: vou me atrasar 10 min", "define: nitpick", "como digo “cobrar” em inglês?"];

function seconds(ms: number | null) {
  return ms === null ? "–" : `${(ms / 1000).toFixed(1)} s`;
}

function tokens(n: number) {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
}

export function Panel() {
  const [settings, setSettings] = useState(loadSettings);
  const mode = useResolvedMode(settings.mode);
  const client = useMemo(() => createClient({ baseUrl: settings.baseUrl, token: settings.token }), [settings.baseUrl, settings.token]);
  const [input, setInput] = useState("");
  const [selection, setSelection] = useState<Selection>(null);
  const [override, setOverride] = useState<AskMode | null>(null);
  const [tone, setTone] = useState<FixTone>("neutral");
  const [run, setRun] = useState<Run | null>(null);
  const [view, setView] = useState<"home" | "history" | "result">("home");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [active, setActive] = useState(0);
  const [toast, setToast] = useState("");
  const abort = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => applyTheme(settings.theme, mode), [settings.theme, mode]);

  const configured = !!settings.token && !!settings.baseUrl;
  const detected = useMemo(() => detectMode(input, !!selection), [input, selection]);
  const activeMode: AskMode | null = view === "history" ? null : (override ?? (run && view === "result" && !input ? run.mode : detected.mode));
  const historyQuery = input.startsWith("/h") ? input.slice(2).trim() : null;

  const flash = useCallback((text: string) => {
    setToast(text);
    window.setTimeout(() => setToast(""), 1600);
  }, []);

  const refreshStats = useCallback(async () => {
    if (!configured) return;
    try {
      const s = await client.askStats();
      const weekly = s.plan?.weekly ? ` · plan ${s.plan.weekly.usedPercent}% this week` : "";
      await setTrayStatus(`Today: ${s.today.questions} asked · avg ${seconds(s.today.avgTotalMs)}${weekly}`);
    } catch {
      await setTrayStatus("Can't reach the Done server");
    }
  }, [client, configured]);

  useEffect(() => {
    void refreshStats();
    const timer = window.setInterval(refreshStats, 60_000);
    return () => window.clearInterval(timer);
  }, [refreshStats]);

  const loadHistory = useCallback(
    async (q?: string) => {
      if (!configured) return;
      try {
        setHistory(await client.history({ q, limit: q ? 30 : 6 }));
        setActive(0);
      } catch {
        setHistory([]);
      }
    },
    [client, configured],
  );

  const reset = useCallback(() => {
    abort.current?.abort();
    setInput("");
    setOverride(null);
    setTone("neutral");
    setRun(null);
    setView("home");
  }, []);

  useEffect(() => {
    let off: (() => void) | undefined;
    void onPanelOpen((payload: OpenPayload) => {
      setSettings(loadSettings());
      reset();
      setSelection(payload.selection);
      void loadHistory();
      requestAnimationFrame(() => inputRef.current?.focus());
    }).then((fn) => (off = fn));
    void loadHistory();
    inputRef.current?.focus();
    return () => off?.();
  }, [loadHistory, reset]);

  useEffect(() => {
    if (historyQuery !== null) {
      setView("history");
      const t = window.setTimeout(() => loadHistory(historyQuery || undefined), 150);
      return () => window.clearTimeout(t);
    }
  }, [historyQuery, loadHistory]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => void fitWindow(el.getBoundingClientRect().height + 48));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const submit = useCallback(
    async (opts: { mode?: AskMode; tone?: FixTone; text?: string } = {}) => {
      const text = (opts.text ?? input).trim() || (selection ? "fix" : "");
      if (!text || !configured) return;
      const chosen = opts.mode ?? override ?? undefined;
      const followUpOf = run?.mode === "ask" && run.id && view === "result" && !chosen && detectMode(text, !!selection).mode === "ask" ? run.id : undefined;
      abort.current?.abort();
      const controller = new AbortController();
      abort.current = controller;
      setView("result");
      setInput("");
      setRun({ id: null, mode: chosen ?? detectMode(text, !!selection).mode, question: text, raw: "", result: null, metrics: null, error: null, streaming: true, saved: false });
      const apply = (event: AskEvent) =>
        setRun((r) => {
          if (!r) return r;
          switch (event.type) {
            case "start":
              return { ...r, id: event.id, mode: event.mode };
            case "delta":
              return { ...r, raw: r.raw + event.text };
            case "result":
              return { ...r, result: event.result };
            case "done":
              return { ...r, metrics: event.metrics, streaming: false };
            case "error":
              return { ...r, error: event.message, streaming: false };
          }
        });
      try {
        await client.ask(
          {
            text,
            mode: chosen,
            selection: selection ? { text: selection.text, app: selection.app ?? undefined } : undefined,
            tone: opts.tone ?? tone,
            followUpOf,
          },
          apply,
          controller.signal,
        );
        void refreshStats();
      } catch (e) {
        if (controller.signal.aborted) return;
        setRun((r) => (r ? { ...r, streaming: false, error: e instanceof Error && e.message ? `Couldn't reach the Done server. ${e.message}` : "Couldn't reach the Done server." } : r));
      }
    },
    [client, configured, input, override, refreshStats, run, selection, tone, view],
  );

  const resultData = useMemo(() => {
    if (!run) return null;
    if (run.result) return "data" in run.result ? run.result.data : null;
    return run.mode === "ask" ? null : parsePartialJson(run.raw);
  }, [run]);

  const fixText = run?.mode === "fix" ? ((resultData as { text?: string } | null)?.text ?? "") : "";
  const translations = run?.mode === "translate" ? (((resultData as { versions?: { text?: string }[] } | null)?.versions ?? []).map((v) => v?.text ?? "")) : [];

  const doCopy = useCallback(
    async (text: string) => {
      if (text && (await copyText(text))) flash("Copied");
    },
    [flash],
  );

  const doSave = useCallback(async () => {
    if (!run?.id || run.streaming) return;
    const item = await client.setSaved(run.id, !run.saved).catch(() => null);
    if (item) {
      setRun({ ...run, saved: item.saved });
      flash(item.saved ? "Saved" : "Removed from saved");
    }
  }, [client, flash, run]);

  const doReplace = useCallback(async () => {
    if (!fixText || !selection) return;
    const ok = await replaceSelection(fixText);
    if (!ok) {
      await copyText(fixText);
      flash("Copied. Paste it with ⌘V");
    }
  }, [fixText, flash, selection]);

  const openHistoryItem = useCallback((item: HistoryItem) => {
    setRun({
      id: item.id,
      mode: item.mode,
      question: item.input,
      raw: "",
      result: item.result,
      metrics: item.metrics,
      error: item.error ? "This one didn't finish." : null,
      streaming: false,
      saved: item.saved,
    });
    setInput("");
    setView("result");
  }, []);

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if (e.key === "Escape") {
        e.preventDefault();
        if (run?.streaming) abort.current?.abort();
        else if (view === "history") {
          setInput("");
          setView(run ? "result" : "home");
        } else void hidePanel().then(reset);
        return;
      }
      if (view === "history") {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          setActive((a) => Math.min(a + 1, history.length - 1));
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          setActive((a) => Math.max(a - 1, 0));
          return;
        }
        if (e.key === "Enter" && history[active]) {
          e.preventDefault();
          openHistoryItem(history[active]!);
          return;
        }
      }
      if (meta && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setInput("/h ");
        return;
      }
      if (meta && e.key === "Enter" && run?.mode === "fix") {
        e.preventDefault();
        void doReplace();
        return;
      }
      if (meta && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void doSave();
        return;
      }
      if (meta && /^[1-3]$/.test(e.key) && translations[Number(e.key) - 1]) {
        e.preventDefault();
        void doCopy(translations[Number(e.key) - 1]!);
        return;
      }
      if (meta && e.shiftKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        const text = run?.mode === "ask" ? (run.result && "text" in run.result ? run.result.text : run.raw) : fixText || translations[0] || "";
        void doCopy(text);
        return;
      }
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void submit();
      }
    },
    [active, doCopy, doReplace, doSave, fixText, history, openHistoryItem, reset, run, submit, translations, view],
  );

  const placeholder = !configured
    ? "Connect Done to your server first"
    : selection
      ? "fix · translate · explain · or ask about the selection"
      : run?.mode === "ask" && view === "result"
        ? "Ask a follow-up…"
        : "Ask, translate, or look up a word…";

  const hints: [string, string][] =
    view === "history"
      ? [["↑↓", "Move"], ["↵", "Open"], ["esc", "Back"]]
      : run?.mode === "fix" && selection
        ? [["⌘↵", `Replace${selection.app ? ` in ${selection.app}` : ""}`], ["⌘S", "Save"]]
        : run?.mode === "translate"
          ? [["⌘1", "Copy neutral"], ["⌘2", "Copy casual"]]
          : run && view === "result"
            ? [["⌘S", run.saved ? "Unsave" : "Save"], ["⇧⌘C", "Copy"]]
            : [["↵", "Ask"], ["⌘K", "History"], ["esc", "Close"]];

  return (
    <div className="panel-wrap">
      <div className="panel" ref={rootRef} onKeyDown={onKeyDown}>
        {selection && (
          <div className="selection">
            <div className="selection-head">
              <Chip tone="accent">{selection.app ?? "Selection"}</Chip>
              <span>Selected text</span>
              <button type="button" className="link" onClick={() => setSelection(null)}>
                Remove
              </button>
            </div>
            <p>“{selection.text.length > 280 ? `${selection.text.slice(0, 280)}…` : selection.text}”</p>
          </div>
        )}

        <div className="input-row">
          <img className={`dino${run?.streaming ? " thinking" : ""}`} src={mascot} alt="" />
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            placeholder={placeholder}
            disabled={!configured}
            onChange={(e) => setInput(e.target.value)}
            spellCheck={false}
            autoFocus
          />
          <button type="button" className="icon-btn" title="Dictate: press the 🎤 key or Fn twice" onClick={() => inputRef.current?.focus()}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="9" y="3" width="6" height="11" rx="3" stroke="currentColor" strokeWidth="2" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
          <Key>esc</Key>
        </div>

        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t.mode}
              type="button"
              className={`tab${activeMode === t.mode || (t.mode === "word" && activeMode === "say") ? " on" : ""}`}
              onClick={() => {
                setOverride(t.mode);
                if (input.trim() || (t.mode === "fix" && selection)) void submit({ mode: t.mode });
                else if (run && view === "result") void submit({ mode: t.mode, text: run.question });
                inputRef.current?.focus();
              }}
            >
              {t.label}
            </button>
          ))}
          <span className="grow" />
          <button type="button" className={`tab${view === "history" ? " on" : ""}`} onClick={() => setInput("/h ")}>
            History <Key>⌘K</Key>
          </button>
        </div>

        <div className="body" key={view === "result" ? `r-${run?.question}` : view}>
          {!configured && (
            <div className="setup">
              <p>
                <b>Connect Done to your server.</b> Add the server address and access token in Settings.
              </p>
              <button type="button" className="btn primary" onClick={() => void openMain()}>
                Open settings
              </button>
            </div>
          )}

          {configured && view === "home" && (
            <>
              {!selection && (
                <section>
                  <h3 className="eyebrow">Try</h3>
                  <div className="row wrap">
                    {suggestions.map((s) => (
                      <button key={s} type="button" className="suggestion" onClick={() => void submit({ text: s })}>
                        {s}
                      </button>
                    ))}
                  </div>
                </section>
              )}
              {selection && (
                <div className="row wrap">
                  {(["fix", "translate", "word"] as AskMode[]).map((m) => (
                    <button key={m} type="button" className="suggestion" onClick={() => void submit({ mode: m, text: m === "fix" ? "fix" : m === "translate" ? "translate" : "o que significa?" })}>
                      {m === "fix" ? "Fix my English" : m === "translate" ? "Translate" : "Explain"}
                    </button>
                  ))}
                </div>
              )}
              {history.length > 0 && (
                <section>
                  <h3 className="eyebrow">Recent</h3>
                  <HistoryList items={history} active={-1} onPick={openHistoryItem} />
                </section>
              )}
            </>
          )}

          {configured && view === "history" && <HistoryList items={history} active={active} onPick={openHistoryItem} />}

          {configured && view === "result" && run && (
            <>
              <p className="question">{run.question}</p>
              {run.mode === "fix" && (
                <div className="tabs tone">
                  <span className="muted">Tone</span>
                  {(["neutral", "friendlier", "shorter"] as FixTone[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`tab${tone === t ? " on" : ""}`}
                      onClick={() => {
                        setTone(t);
                        void submit({ mode: "fix", tone: t, text: run.question });
                      }}
                    >
                      {t[0]!.toUpperCase() + t.slice(1)}
                    </button>
                  ))}
                </div>
              )}
              {run.mode === "ask" && (run.raw || run.result) && <AskView text={run.result && "text" in run.result ? run.result.text : run.raw} streaming={run.streaming} />}
              {run.mode !== "ask" && resultData !== null && typeof resultData === "object" && (
                <div className="structured">
                  {run.mode === "translate" && <TranslateView data={resultData as never} onCopy={doCopy} />}
                  {run.mode === "word" && <WordView data={resultData as never} />}
                  {run.mode === "say" && <SayView data={resultData as never} />}
                  {run.mode === "fix" && <FixView data={resultData as never} />}
                </div>
              )}
              {run.streaming && !run.raw && <div className="skeleton"><i /><i /><i /></div>}
              {run.error && (
                <div className="error">
                  <p>{run.error}</p>
                  <button type="button" className="btn" onClick={() => void submit({ mode: run.mode, text: run.question })}>
                    Try again
                  </button>
                </div>
              )}
              {!run.streaming && !run.error && (
                <div className="row actions">
                  {run.mode === "fix" && selection && (
                    <button type="button" className="btn primary" onClick={() => void doReplace()}>
                      Replace{selection.app ? ` in ${selection.app}` : ""}
                    </button>
                  )}
                  {(run.mode === "word" || run.mode === "say") && (
                    <button type="button" className={`btn${run.saved ? "" : " primary"}`} onClick={() => void doSave()}>
                      {run.saved ? "Saved ★" : run.mode === "say" ? "Save expression" : "Save word"}
                    </button>
                  )}
                  {(run.mode === "ask" || run.mode === "fix") && (
                    <button type="button" className="btn" onClick={() => void doCopy(run.mode === "fix" ? fixText : run.result && "text" in run.result ? run.result.text : run.raw)}>
                      Copy
                    </button>
                  )}
                  {run.mode === "ask" && (
                    <button type="button" className="btn quiet" onClick={() => void doSave()}>
                      {run.saved ? "Saved ★" : "Save"}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        <div className="footer">
          {run?.metrics ? (
            <span className="meta">
              <i className="dot" />
              Codex · first word {seconds(run.metrics.firstTokenMs)} · {seconds(run.metrics.totalMs)} · {tokens(run.metrics.inputTokens + run.metrics.outputTokens)} tokens
            </span>
          ) : run?.streaming ? (
            <span className="meta">
              <i className="dot pulse" />
              Codex is thinking…
            </span>
          ) : (
            <span />
          )}
          <span className="grow" />
          {hints.map(([k, l]) => (
            <span key={k} className="hint">
              <Key>{k}</Key>
              {l}
            </span>
          ))}
        </div>
        <div className={`toast${toast ? " show" : ""}`}>{toast}</div>
      </div>
    </div>
  );
}
