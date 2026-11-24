import { Database } from "bun:sqlite";
import { config } from "./config.ts";

export const db = new Database(config.dbPath, { create: true });

db.exec(`
  pragma journal_mode = wal;
  create table if not exists jobs (
    id text primary key,
    kind text not null,
    status text not null,
    input text,
    output text,
    error text,
    created_at integer not null,
    finished_at integer
  );
  create table if not exists habit_logs (
    id text primary key,
    habit text not null,
    amount real not null,
    source text not null,
    day text not null,
    at integer not null
  );
  create index if not exists habit_logs_day on habit_logs (day);
  create table if not exists push_subscriptions (
    endpoint text primary key,
    json text not null,
    created_at integer not null
  );
`);

export type JobStatus = "running" | "done" | "failed" | "login_required";

export type Job = {
  id: string;
  kind: string;
  status: JobStatus;
  input: string | null;
  output: string | null;
  error: string | null;
  created_at: number;
  finished_at: number | null;
};

export function listJobs(limit = 30): Job[] {
  return db.query("select * from jobs order by created_at desc limit ?").all(limit) as Job[];
}

export function getJob(id: string): Job | null {
  return (db.query("select * from jobs where id = ?").get(id) as Job | undefined) ?? null;
}
