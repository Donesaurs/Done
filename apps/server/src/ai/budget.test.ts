import { describe, expect, test } from "bun:test";
import { setup } from "./fixtures.ts";
import { emptyUsage } from "./prices.ts";
import { setSetting } from "./store.ts";

function spend(context: ReturnType<typeof setup>, provider: "anthropic" | "openai", outputTokens: number) {
  context.ledger.record({
    taskId: "chat.turn",
    taskVersion: 1,
    engine: "llm",
    provider,
    tier: "smart",
    usage: [{ ...emptyUsage(), model: "claude-sonnet-5-5", outputTokens }],
    durationMs: 10,
    outcome: "ok",
  });
}

describe("usage ledger", () => {
  test("sums month-to-date cost per provider", () => {
    const context = setup();
    spend(context, "anthropic", 1_000_000);
    spend(context, "openai", 500_000);
    expect(context.ledger.monthToDate("anthropic")).toBeCloseTo(10, 10);
    expect(context.ledger.monthToDate("openai")).toBeCloseTo(5, 10);
    expect(context.ledger.summary()[0]).toMatchObject({ provider: "anthropic", taskId: "chat.turn", runs: 1 });
  });

  test("starts a new month in the configured time zone", () => {
    const context = setup();
    context.time.set(Date.parse("2026-12-01T02:00:00Z"));
    spend(context, "anthropic", 1_000_000);
    context.time.set(Date.parse("2026-12-01T03:30:00Z"));
    expect(context.ledger.monthToDate("anthropic")).toBe(0);
  });
});

describe("budget guard", () => {
  test("notifies once at 80% and keeps running", () => {
    const context = setup();
    setSetting(context.db, "ai.monthlyCapUsd", { anthropic: 10 });
    spend(context, "anthropic", 850_000);
    expect(context.budget.check("anthropic", "smart").allowed).toBe(true);
    expect(context.budget.check("anthropic", "deep").allowed).toBe(true);
    expect(context.notices).toEqual([{ provider: "anthropic", level: "warn", spentUsd: 8.5, capUsd: 10 }]);
  });

  test("at 100% blocks smart and deep but lets fast through", () => {
    const context = setup();
    setSetting(context.db, "ai.monthlyCapUsd", { anthropic: 10 });
    spend(context, "anthropic", 1_000_000);
    expect(context.budget.check("anthropic", "smart").allowed).toBe(false);
    expect(context.budget.check("anthropic", "deep").allowed).toBe(false);
    expect(context.budget.check("anthropic", "fast").allowed).toBe(true);
    expect(context.notices.map((notice) => notice.level)).toEqual(["block"]);
  });

  test("uses the $25 default cap", () => {
    const context = setup();
    expect(context.budget.capFor("openai")).toBe(25);
  });
});
