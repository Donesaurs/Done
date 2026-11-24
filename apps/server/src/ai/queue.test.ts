import { describe, expect, test } from "bun:test";
import { Database } from "bun:sqlite";
import { GatewayError } from "./errors.ts";
import { chatInput, chatOutput, classifyInput, classifyOutput, clock, setup } from "./fixtures.ts";
import { FakeProvider } from "./providers/fake.ts";
import { JobQueue } from "./queue.ts";
import { migrateAi, setSetting } from "./store.ts";

function queue(options: { lanes?: Partial<Record<"browser" | "llm" | "agent" | "codex", number>> } = {}) {
  const db = new Database(":memory:");
  migrateAi(db);
  const time = clock();
  const jobs = new JobQueue(db, { now: time.now, random: () => 1, backoffBaseMs: 1_000, backoffMaxMs: 60_000, ...options });
  return { db, time, jobs };
}

describe("job queue", () => {
  test("an idempotency key never creates a second job", () => {
    const { jobs } = queue();
    jobs.register("noop", { lane: "llm", handler: async () => ({ state: "done" }) });
    const first = jobs.enqueue("noop", { a: 1 }, { idempotencyKey: "k" });
    const second = jobs.enqueue("noop", { a: 2 }, { idempotencyKey: "k" });
    expect(second).toEqual({ id: first.id, created: false });
    expect(jobs.list()).toHaveLength(1);
  });

  test("lanes cap how many jobs run at once", async () => {
    const { jobs } = queue({ lanes: { browser: 1, llm: 2 } });
    let running = 0;
    let peak = 0;
    const work = async () => {
      running += 1;
      peak = Math.max(peak, running);
      await Bun.sleep(5);
      running -= 1;
      return { state: "done" as const };
    };
    jobs.register("scrape", { lane: "browser", handler: work });
    jobs.register("call", { lane: "llm", handler: work });
    for (let index = 0; index < 3; index += 1) {
      jobs.enqueue("scrape", index);
      jobs.enqueue("call", index);
    }
    expect(await jobs.tick()).toBe(3);
    expect(peak).toBe(3);
    expect(jobs.list("queued").map((job) => job.kind).sort()).toEqual(["call", "scrape", "scrape"]);
  });

  test("retries retryable errors with exponential backoff, then fails", async () => {
    const { jobs, time } = queue();
    jobs.register("flaky", {
      lane: "llm",
      maxAttempts: 3,
      handler: async () => {
        throw new GatewayError("overloaded", "busy");
      },
    });
    const { id } = jobs.enqueue("flaky", null);
    const start = time.now();
    await jobs.tick();
    expect(jobs.get(id)).toMatchObject({ state: "queued", attempts: 1, runAfter: start + 1_000, errorKind: "overloaded" });
    expect(await jobs.tick()).toBe(0);
    time.advance(1_000);
    await jobs.tick();
    expect(jobs.get(id)).toMatchObject({ state: "queued", attempts: 2, runAfter: time.now() + 2_000 });
    time.advance(2_000);
    await jobs.tick();
    expect(jobs.get(id)).toMatchObject({ state: "failed", attempts: 3 });
  });

  test("honours retry-after when it is longer than the backoff", async () => {
    const { jobs, time } = queue();
    jobs.register("limited", {
      lane: "llm",
      handler: async () => {
        throw new GatewayError("rate_limited", "slow", 45_000);
      },
    });
    const { id } = jobs.enqueue("limited", null);
    await jobs.tick();
    expect(jobs.get(id)!.runAfter).toBe(time.now() + 45_000);
  });

  test("never retries non-retryable errors", async () => {
    const { jobs } = queue();
    let calls = 0;
    jobs.register("bad", {
      lane: "llm",
      handler: async () => {
        calls += 1;
        throw new GatewayError("invalid_request", "bad");
      },
    });
    const { id } = jobs.enqueue("bad", null);
    await jobs.tick();
    await jobs.tick();
    expect(calls).toBe(1);
    expect(jobs.get(id)).toMatchObject({ state: "failed", errorKind: "invalid_request" });
  });

  test("plain exceptions are failures, not retries", async () => {
    const { jobs } = queue();
    jobs.register("bug", {
      lane: "llm",
      handler: async () => {
        throw new TypeError("undefined is not a function");
      },
    });
    const { id } = jobs.enqueue("bug", null);
    await jobs.tick();
    expect(jobs.get(id)).toMatchObject({ state: "failed", errorKind: "internal" });
  });

  test("a budget block waits for you and can be retried", async () => {
    const { jobs } = queue();
    let blocked = true;
    jobs.register("smart", {
      lane: "llm",
      handler: async () => {
        if (blocked) throw new GatewayError("budget_blocked", "cap");
        return { state: "done", output: "ok" };
      },
    });
    const { id } = jobs.enqueue("smart", null);
    await jobs.tick();
    expect(jobs.get(id)!.state).toBe("waiting_for_you");
    blocked = false;
    expect(jobs.retry(id)).toBe(true);
    await jobs.tick();
    expect(jobs.get(id)).toMatchObject({ state: "done", output: "ok" });
  });

  test("jobs left running by a crash are picked up again after their lease", async () => {
    const { db, jobs, time } = queue();
    jobs.register("long", { lane: "llm", handler: async () => ({ state: "done" }) });
    const { id } = jobs.enqueue("long", null);
    jobs.claim("llm");
    expect(jobs.recover()).toBe(0);
    time.advance(31 * 60_000);
    expect(jobs.recover()).toBe(1);
    expect(jobs.get(id)!.state).toBe("queued");
    expect(db.query("select attempts from queue_jobs where id = ?").get(id)).toEqual({ attempts: 1 });
  });

  test("cancel only touches jobs that have not started", () => {
    const { jobs } = queue();
    jobs.register("noop", { lane: "llm", handler: async () => ({ state: "done" }) });
    const { id } = jobs.enqueue("noop", null);
    expect(jobs.cancel(id)).toBe(true);
    expect(jobs.cancel(id)).toBe(false);
  });
});

describe("AI runtime", () => {
  test("an enqueued task runs through the gateway and finishes", async () => {
    const anthropic = new FakeProvider("anthropic").reply("classroom.classify", classifyOutput);
    const context = setup({ providers: [anthropic] });
    const { id } = context.enqueueTask("classroom.classify", classifyInput);
    expect(context.enqueueTask("classroom.classify", classifyInput).created).toBe(false);
    await context.queue.tick();
    const job = context.queue.get(id)!;
    expect(job.state).toBe("done");
    expect((job.output as { output: unknown }).output).toEqual(classifyOutput);
    expect(context.db.query("select job_id from ai_runs").get()).toEqual({ job_id: id });
  });

  test("a chat turn with proposals waits for you", async () => {
    const anthropic = new FakeProvider("anthropic").reply("chat.turn", chatOutput);
    const context = setup({ providers: [anthropic] });
    const { id } = context.enqueueTask("chat.turn", chatInput);
    await context.queue.tick();
    expect(context.queue.get(id)!.state).toBe("waiting_for_you");
    expect(context.proposals.pending().every((card) => card.jobId === id)).toBe(true);
    expect(context.queue.complete(id)).toBe(true);
  });

  test("a provider outage is retried later by the queue", async () => {
    const anthropic = new FakeProvider("anthropic")
      .fail("classroom.classify", new GatewayError("network", "offline"))
      .reply("classroom.classify", classifyOutput);
    const context = setup({ providers: [anthropic] });
    setSetting(context.db, "ai.monthlyCapUsd", { anthropic: 25 });
    const { id } = context.enqueueTask("classroom.classify", classifyInput);
    await context.queue.tick();
    expect(context.queue.get(id)!.state).toBe("queued");
    context.time.advance(60_000);
    await context.queue.tick();
    expect(context.queue.get(id)!.state).toBe("done");
  });
});
