import { AskResult, type AskMetrics, type AskMode, type HistoryItem } from "@done/contracts";
import { db } from "../db.ts";

db.exec(`
  create table if not exists ask_history (
    id text primary key,
    at integer not null,
    mode text not null,
    input text not null,
    selection text,
    selection_app text,
    preview text not null default '',
    result_json text,
    thread_id text,
    engine text,
    model text,
    first_token_ms integer,
    total_ms integer,
    input_tokens integer,
    cached_tokens integer,
    output_tokens integer,
    saved integer not null default 0,
    error text
  );
  create index if not exists ask_history_at on ask_history (at);
`);

type Row = {
  id: string;
  at: number;
  mode: AskMode;
  input: string;
  selection: string | null;
  preview: string;
  result_json: string | null;
  thread_id: string | null;
  engine: string | null;
  model: string | null;
  first_token_ms: number | null;
  total_ms: number | null;
  input_tokens: number | null;
  cached_tokens: number | null;
  output_tokens: number | null;
  saved: number;
  error: string | null;
};

export function previewOf(result: AskResult): string {
  switch (result.mode) {
    case "ask":
      return result.text.replace(/\s+/g, " ").slice(0, 160);
    case "translate":
      return result.data.versions[0]?.text ?? "";
    case "word":
      return result.data.meaning;
    case "say":
      return result.data.senses.flatMap((s) => s.options.filter((o) => o.closest).map((o) => o.text)).join(", ");
    case "fix":
      return result.data.text;
  }
}

function toItem(row: Row): HistoryItem {
  let result: AskResult | null = null;
  if (row.result_json) {
    const parsed = AskResult.safeParse(JSON.parse(row.result_json));
    if (parsed.success) result = parsed.data;
  }
  const metrics: AskMetrics | null =
    row.total_ms === null
      ? null
      : {
          engine: row.engine ?? "unknown",
          model: row.model,
          firstTokenMs: row.first_token_ms,
          totalMs: row.total_ms,
          inputTokens: row.input_tokens ?? 0,
          cachedInputTokens: row.cached_tokens ?? 0,
          outputTokens: row.output_tokens ?? 0,
        };
  return { id: row.id, at: row.at, mode: row.mode, input: row.input, selection: row.selection, preview: row.preview, result, saved: row.saved === 1, metrics, error: row.error };
}

export function startEntry(entry: { id: string; mode: AskMode; input: string; selection?: { text: string; app?: string } }) {
  db.query("insert into ask_history (id, at, mode, input, selection, selection_app) values (?, ?, ?, ?, ?, ?)").run(
    entry.id,
    Date.now(),
    entry.mode,
    entry.input,
    entry.selection?.text ?? null,
    entry.selection?.app ?? null,
  );
}

export function finishEntry(id: string, result: AskResult, threadId: string, metrics: AskMetrics) {
  db.query(
    `update ask_history set result_json = ?, preview = ?, thread_id = ?, engine = ?, model = ?, first_token_ms = ?, total_ms = ?,
     input_tokens = ?, cached_tokens = ?, output_tokens = ? where id = ?`,
  ).run(
    JSON.stringify(result),
    previewOf(result),
    threadId,
    metrics.engine,
    metrics.model,
    metrics.firstTokenMs,
    metrics.totalMs,
    metrics.inputTokens,
    metrics.cachedInputTokens,
    metrics.outputTokens,
    id,
  );
}

export function failEntry(id: string, error: string, totalMs: number) {
  db.query("update ask_history set error = ?, total_ms = ? where id = ?").run(error, totalMs, id);
}

export function threadOf(id: string): string | null {
  const row = db.query("select thread_id from ask_history where id = ?").get(id) as { thread_id: string | null } | undefined;
  return row?.thread_id ?? null;
}

export function listHistory(opts: { q?: string; limit?: number; saved?: boolean } = {}): HistoryItem[] {
  const where: string[] = [];
  const args: (string | number)[] = [];
  if (opts.q) {
    where.push("(input like ? or preview like ? or selection like ?)");
    const like = `%${opts.q.replace(/[%_]/g, "")}%`;
    args.push(like, like, like);
  }
  if (opts.saved) where.push("saved = 1");
  const sql = `select * from ask_history ${where.length ? `where ${where.join(" and ")}` : ""} order by at desc limit ?`;
  args.push(Math.min(Math.max(opts.limit ?? 30, 1), 200));
  return (db.query(sql).all(...args) as Row[]).map(toItem);
}

export function getHistory(id: string): HistoryItem | null {
  const row = db.query("select * from ask_history where id = ?").get(id) as Row | undefined;
  return row ? toItem(row) : null;
}

export function setSaved(id: string, saved: boolean): HistoryItem | null {
  db.query("update ask_history set saved = ? where id = ?").run(saved ? 1 : 0, id);
  return getHistory(id);
}

export function deleteHistory(id: string): boolean {
  return db.query("delete from ask_history where id = ?").run(id).changes > 0;
}

export function todayStats(since: number) {
  const row = db
    .query(
      `select count(*) as n, avg(total_ms) as avg_total, avg(first_token_ms) as avg_first,
       coalesce(sum(input_tokens), 0) + coalesce(sum(output_tokens), 0) as tokens
       from ask_history where at >= ? and error is null and total_ms is not null`,
    )
    .get(since) as { n: number; avg_total: number | null; avg_first: number | null; tokens: number };
  return {
    questions: row.n,
    avgTotalMs: row.avg_total === null ? null : Math.round(row.avg_total),
    avgFirstTokenMs: row.avg_first === null ? null : Math.round(row.avg_first),
    tokens: row.tokens,
  };
}
