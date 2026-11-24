import type { Database } from "bun:sqlite";

export function migrateAi(db: Database) {
  db.exec(`
    pragma foreign_keys = on;
    create table if not exists settings (
      key text primary key,
      value text not null,
      updated_at integer not null
    );
    create table if not exists queue_jobs (
      id text primary key,
      kind text not null,
      lane text not null,
      state text not null check (state in ('queued', 'running', 'waiting_for_you', 'done', 'failed', 'cancelled')),
      idempotency_key text unique,
      input text not null,
      output text,
      error_kind text,
      error text,
      attempts integer not null default 0,
      max_attempts integer not null,
      run_after integer not null,
      lease_until integer,
      created_at integer not null,
      updated_at integer not null
    );
    create index if not exists queue_jobs_ready on queue_jobs (state, lane, run_after);
    create table if not exists ai_runs (
      id text primary key,
      job_id text,
      task_id text not null,
      task_version integer not null,
      engine text not null,
      provider text not null,
      model text not null,
      tier text not null,
      month text not null,
      input_tokens integer not null,
      output_tokens integer not null,
      cache_read_tokens integer not null,
      cache_write_tokens integer not null,
      cost_usd real not null,
      duration_ms integer not null,
      outcome text not null,
      error_kind text,
      created_at integer not null
    );
    create index if not exists ai_runs_month on ai_runs (provider, month);
    create table if not exists proposals (
      id text primary key,
      job_id text,
      run_id text,
      kind text not null,
      title text not null,
      payload text not null,
      state text not null check (state in ('pending', 'accepted', 'rejected', 'expired', 'applied')),
      created_at integer not null,
      decided_at integer
    );
    create index if not exists proposals_pending on proposals (state, created_at);
    create table if not exists notices (
      key text primary key,
      created_at integer not null
    );
  `);
}

export function monthKey(at: number, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(at);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  return `${year}-${month}`;
}

export function getSetting<T>(db: Database, key: string, fallback: T): T {
  const row = db.query("select value from settings where key = ?").get(key) as { value: string } | null;
  return row ? (JSON.parse(row.value) as T) : fallback;
}

export function setSetting(db: Database, key: string, value: unknown, now = Date.now()) {
  db.query(
    "insert into settings (key, value, updated_at) values (?, ?, ?) on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at",
  ).run(key, JSON.stringify(value), now);
}

export function claimNotice(db: Database, key: string, now = Date.now()) {
  const result = db.query("insert or ignore into notices (key, created_at) values (?, ?)").run(key, now);
  return result.changes === 1;
}
