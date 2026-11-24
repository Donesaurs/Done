import type { Database } from "bun:sqlite";
import { asGatewayError } from "./errors.ts";
import type { Lane } from "./types.ts";

export type JobState = "queued" | "running" | "waiting_for_you" | "done" | "failed" | "cancelled";

export type QueueJob = {
  id: string;
  kind: string;
  lane: Lane;
  state: JobState;
  idempotencyKey: string | null;
  input: unknown;
  output: unknown;
  errorKind: string | null;
  error: string | null;
  attempts: number;
  maxAttempts: number;
  runAfter: number;
  createdAt: number;
  updatedAt: number;
};

export type JobOutcome = { state: "done"; output?: unknown } | { state: "waiting_for_you"; output?: unknown };

export type JobHandler = (job: QueueJob) => Promise<JobOutcome>;

export type JobKind = { lane: Lane; handler: JobHandler; maxAttempts?: number };

export type QueueOptions = {
  lanes?: Partial<Record<Lane, number>>;
  now?: () => number;
  random?: () => number;
  backoffBaseMs?: number;
  backoffMaxMs?: number;
  leaseMs?: number;
};

export const defaultLaneLimits: Record<Lane, number> = { browser: 1, llm: 3, agent: 1, codex: 1 };

const waitingKinds = new Set(["budget_blocked", "auth"]);

type Row = {
  id: string;
  kind: string;
  lane: Lane;
  state: JobState;
  idempotency_key: string | null;
  input: string;
  output: string | null;
  error_kind: string | null;
  error: string | null;
  attempts: number;
  max_attempts: number;
  run_after: number;
  created_at: number;
  updated_at: number;
};

function fromRow(row: Row): QueueJob {
  return {
    id: row.id,
    kind: row.kind,
    lane: row.lane,
    state: row.state,
    idempotencyKey: row.idempotency_key,
    input: JSON.parse(row.input),
    output: row.output === null ? null : JSON.parse(row.output),
    errorKind: row.error_kind,
    error: row.error,
    attempts: row.attempts,
    maxAttempts: row.max_attempts,
    runAfter: row.run_after,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class JobQueue {
  private readonly kinds = new Map<string, JobKind>();
  private readonly limits: Record<Lane, number>;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly backoffBaseMs: number;
  private readonly backoffMaxMs: number;
  private readonly leaseMs: number;
  private readonly inFlight = new Set<Promise<void>>();
  private timer: Timer | undefined;

  constructor(
    private readonly db: Database,
    options: QueueOptions = {},
  ) {
    this.limits = { ...defaultLaneLimits, ...options.lanes };
    this.now = options.now ?? Date.now;
    this.random = options.random ?? Math.random;
    this.backoffBaseMs = options.backoffBaseMs ?? 30_000;
    this.backoffMaxMs = options.backoffMaxMs ?? 30 * 60_000;
    this.leaseMs = options.leaseMs ?? 30 * 60_000;
  }

  register(kind: string, definition: JobKind) {
    this.kinds.set(kind, definition);
    return this;
  }

  enqueue(kind: string, input: unknown, options: { idempotencyKey?: string; runAfter?: number } = {}) {
    const definition = this.kinds.get(kind);
    if (!definition) throw new Error(`No job kind named ${kind}`);
    if (options.idempotencyKey) {
      const existing = this.db.query("select id from queue_jobs where idempotency_key = ?").get(options.idempotencyKey) as
        | { id: string }
        | null;
      if (existing) return { id: existing.id, created: false };
    }
    const id = crypto.randomUUID();
    const at = this.now();
    this.db
      .query(
        `insert into queue_jobs (id, kind, lane, state, idempotency_key, input, max_attempts, run_after, created_at, updated_at)
         values (?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        kind,
        definition.lane,
        options.idempotencyKey ?? null,
        JSON.stringify(input ?? null),
        definition.maxAttempts ?? 4,
        options.runAfter ?? at,
        at,
        at,
      );
    return { id, created: true };
  }

  get(id: string) {
    const row = this.db.query("select * from queue_jobs where id = ?").get(id) as Row | null;
    return row ? fromRow(row) : null;
  }

  list(state?: JobState) {
    const rows = state
      ? (this.db.query("select * from queue_jobs where state = ? order by created_at").all(state) as Row[])
      : (this.db.query("select * from queue_jobs order by created_at").all() as Row[]);
    return rows.map(fromRow);
  }

  backoffMs(attempt: number, retryAfterMs?: number) {
    const exponential = Math.min(this.backoffMaxMs, this.backoffBaseMs * 2 ** Math.max(0, attempt - 1));
    const jittered = Math.round(exponential * (0.5 + this.random() / 2));
    return Math.max(jittered, retryAfterMs ?? 0);
  }

  recover() {
    const at = this.now();
    return this.db
      .query("update queue_jobs set state = 'queued', lease_until = null, updated_at = ? where state = 'running' and lease_until < ?")
      .run(at, at).changes;
  }

  retry(id: string) {
    return (
      this.db
        .query(
          "update queue_jobs set state = 'queued', attempts = 0, run_after = ?, error = null, error_kind = null, updated_at = ? where id = ? and state in ('failed', 'waiting_for_you')",
        )
        .run(this.now(), this.now(), id).changes === 1
    );
  }

  cancel(id: string) {
    return (
      this.db
        .query("update queue_jobs set state = 'cancelled', updated_at = ? where id = ? and state in ('queued', 'waiting_for_you')")
        .run(this.now(), id).changes === 1
    );
  }

  complete(id: string, output?: unknown) {
    return (
      this.db
        .query("update queue_jobs set state = 'done', output = ?, updated_at = ? where id = ? and state = 'waiting_for_you'")
        .run(JSON.stringify(output ?? null), this.now(), id).changes === 1
    );
  }

  claim(lane: Lane) {
    const at = this.now();
    return this.db.transaction(() => {
      const running = (this.db.query("select count(*) as n from queue_jobs where lane = ? and state = 'running'").get(lane) as { n: number }).n;
      const free = this.limits[lane] - running;
      if (free <= 0) return [];
      const rows = this.db
        .query(
          "select * from queue_jobs where lane = ? and state = 'queued' and run_after <= ? order by run_after, created_at limit ?",
        )
        .all(lane, at, free) as Row[];
      const mark = this.db.query(
        "update queue_jobs set state = 'running', attempts = attempts + 1, lease_until = ?, updated_at = ? where id = ?",
      );
      for (const row of rows) mark.run(at + this.leaseMs, at, row.id);
      return rows.map((row) => fromRow({ ...row, state: "running", attempts: row.attempts + 1 }));
    })();
  }

  async tick() {
    const started: Promise<void>[] = [];
    for (const lane of Object.keys(this.limits) as Lane[]) {
      for (const job of this.claim(lane)) started.push(this.track(this.execute(job)));
    }
    await Promise.all(started);
    return started.length;
  }

  start(intervalMs = 1000) {
    this.recover();
    this.timer ??= setInterval(() => void this.tick(), intervalMs);
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    await Promise.all(this.inFlight);
  }

  private track(work: Promise<void>) {
    this.inFlight.add(work);
    return work.finally(() => this.inFlight.delete(work));
  }

  private async execute(job: QueueJob) {
    const definition = this.kinds.get(job.kind);
    try {
      if (!definition) throw new Error(`No handler for ${job.kind}`);
      const outcome = await definition.handler(job);
      this.db
        .query("update queue_jobs set state = ?, output = ?, lease_until = null, error = null, error_kind = null, updated_at = ? where id = ?")
        .run(outcome.state, JSON.stringify(outcome.output ?? null), this.now(), job.id);
    } catch (caught) {
      const error = asGatewayError(caught);
      const at = this.now();
      if (error.retryable && job.attempts < job.maxAttempts) {
        this.db
          .query(
            "update queue_jobs set state = 'queued', run_after = ?, lease_until = null, error = ?, error_kind = ?, updated_at = ? where id = ?",
          )
          .run(at + this.backoffMs(job.attempts, error.retryAfterMs), error.message, error.kind, at, job.id);
        return;
      }
      const state: JobState = waitingKinds.has(error.kind) ? "waiting_for_you" : "failed";
      this.db
        .query("update queue_jobs set state = ?, lease_until = null, error = ?, error_kind = ?, updated_at = ? where id = ?")
        .run(state, error.message, error.kind, at, job.id);
    }
  }
}
