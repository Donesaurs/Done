import type { FixResult, HistoryItem, SayResult, TranslateResult, WordResult } from "@done/contracts";
import { Fragment, type ReactNode } from "react";

type Deep<T> = T extends (infer U)[] ? Deep<U>[] : T extends object ? { [K in keyof T]?: Deep<T[K]> } : T;

export function Key({ children }: { children: ReactNode }) {
  return <kbd className="key">{children}</kbd>;
}

export function Chip({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "accent" | "gold" }) {
  return <span className={`chip chip-${tone}`}>{children}</span>;
}

function inline(text: string) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}>{part.slice(2, -2)}</strong>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}

export function AskView({ text, streaming }: { text: string; streaming: boolean }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="answer">
      {blocks.map((block, i) => {
        const lines = block.split("\n");
        const last = i === blocks.length - 1;
        if (block.startsWith("```")) {
          return (
            <pre key={i}>
              <code>{block.replace(/^```\w*\n?/, "").replace(/```$/, "")}</code>
            </pre>
          );
        }
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l))) {
          return (
            <ul key={i}>
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i}>
            {inline(block)}
            {last && streaming && <span className="caret" />}
          </p>
        );
      })}
    </div>
  );
}

export function TranslateView({ data, onCopy }: { data: Deep<TranslateResult>; onCopy: (text: string) => void }) {
  return (
    <>
      <div className="row">
        <Chip tone="accent">{data.direction === "en-pt" ? "EN → PT" : "PT → EN"}</Chip>
      </div>
      {(data.versions ?? []).map((v, i) => (
        <button key={i} type="button" className="card version" onClick={() => v?.text && onCopy(v.text)}>
          <span className="card-head">
            <span className="label">{v?.label}</span>
            <span className="copy-hint">
              Copy <Key>⌘{i + 1}</Key>
            </span>
          </span>
          <span className="version-text">{v?.text}</span>
        </button>
      ))}
      {data.note && <p className="note">✦ {data.note}</p>}
    </>
  );
}

export function WordView({ data }: { data: Deep<WordResult> }) {
  return (
    <>
      <div className="word-head">
        <h2 className="display">{data.term}</h2>
        {data.ipa && <span className="ipa">{data.ipa}</span>}
        {data.partOfSpeech && <Chip>{data.partOfSpeech}</Chip>}
      </div>
      {data.meaning && <p className="lead">{data.meaning}</p>}
      {data.closestPortuguese && <p className="secondary">Parecido com: {data.closestPortuguese}</p>}
      {!!data.examples?.length && (
        <section>
          <h3 className="eyebrow">Examples</h3>
          {data.examples.map((e, i) => (
            <p key={i} className="example">
              {e}
            </p>
          ))}
        </section>
      )}
      {!!data.similar?.length && (
        <section>
          <h3 className="eyebrow">Similar</h3>
          <div className="row wrap">
            {data.similar.map((s, i) => (
              <Chip key={i}>{s}</Chip>
            ))}
          </div>
        </section>
      )}
      {data.tip && <p className="tip">✦ {data.tip}</p>}
    </>
  );
}

export function SayView({ data }: { data: Deep<SayResult> }) {
  return (
    <>
      <div className="word-head">
        <h2 className="display">{data.term}</h2>
        {data.register && <Chip>PT-BR · {data.register}</Chip>}
      </div>
      {data.summary && <p className="secondary">{data.summary}</p>}
      {(data.senses ?? []).map((sense, i) => (
        <div key={i} className="card sense">
          <p className="sense-head">
            <b>{sense?.title}</b> <span className="muted">{sense?.hint}</span>
          </p>
          {(sense?.options ?? []).map((o, j) => (
            <div key={j} className="option">
              <span className={`option-word${o?.closest ? " best" : ""}`}>{o?.text}</span>
              <span className="option-detail">
                <span className="row">
                  {o?.tone && <Chip tone={o.closest ? "accent" : "neutral"}>{o.tone}</Chip>}
                  {o?.closest && <Chip tone="gold">Closest</Chip>}
                </span>
                {o?.example && <span className="example-inline">“{o.example}”</span>}
              </span>
            </div>
          ))}
        </div>
      ))}
      {data.avoid && <p className="tip">✦ {data.avoid}</p>}
    </>
  );
}

function highlight(text: string, parts: string[]) {
  const marks = parts.filter(Boolean).sort((a, b) => b.length - a.length);
  if (!marks.length) return text;
  const pattern = new RegExp(`(${marks.map((m) => m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "g");
  return text.split(pattern).map((piece, i) => (marks.includes(piece) ? <mark key={i}>{piece}</mark> : <Fragment key={i}>{piece}</Fragment>));
}

export function FixView({ data }: { data: Deep<FixResult> }) {
  const changes = (data.changes ?? []).filter(Boolean);
  return (
    <>
      <div className="card">
        <span className="label">Suggested</span>
        <p className="fixed">{highlight(data.text ?? "", changes.map((c) => c?.to ?? ""))}</p>
      </div>
      {changes.length > 0 && (
        <section>
          <h3 className="eyebrow">What changed</h3>
          {changes.map((c, i) => (
            <p key={i} className="change">
              <s>{c?.from}</s> → <b>{c?.to}</b> <span className="muted">· {c?.why}</span>
            </p>
          ))}
        </section>
      )}
      {data.text && changes.length === 0 && <p className="note">✦ Already reads naturally.</p>}
    </>
  );
}

const modeLabel: Record<string, string> = { ask: "Ask", translate: "Translate", word: "Word", say: "Say it", fix: "Fix" };

function ago(at: number) {
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString([], { weekday: "short" });
}

export function HistoryList({ items, active, onPick }: { items: HistoryItem[]; active: number; onPick: (item: HistoryItem) => void }) {
  if (!items.length) return <p className="empty">Nothing here yet. Your questions and lookups will show up here.</p>;
  return (
    <ul className="history">
      {items.map((item, i) => (
        <li key={item.id}>
          <button type="button" className={`history-row${i === active ? " on" : ""}`} onClick={() => onPick(item)}>
            <Chip tone={item.mode === "say" || item.mode === "word" ? "accent" : "neutral"}>{modeLabel[item.mode]}</Chip>
            <span className="history-text">
              <b>{item.mode === "fix" && item.selection ? item.selection : item.input}</b>
              <span>{item.error ? "Didn't finish" : item.preview}</span>
            </span>
            {item.saved && <span className="star">★</span>}
            <time>{ago(item.at)}</time>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function ResultView({ result, onCopy }: { result: import("@done/contracts").AskResult; onCopy: (text: string) => void }) {
  switch (result.mode) {
    case "ask":
      return <AskView text={result.text} streaming={false} />;
    case "translate":
      return (
        <div className="structured">
          <TranslateView data={result.data} onCopy={onCopy} />
        </div>
      );
    case "word":
      return (
        <div className="structured">
          <WordView data={result.data} />
        </div>
      );
    case "say":
      return (
        <div className="structured">
          <SayView data={result.data} />
        </div>
      );
    case "fix":
      return (
        <div className="structured">
          <FixView data={result.data} />
        </div>
      );
  }
}
