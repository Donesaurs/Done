import { describe, expect, test } from "bun:test";
import { GatewayError } from "./errors.ts";
import { chatInput, chatOutput, classifyInput, classifyOutput, setup, studyInput, studyOutput } from "./fixtures.ts";
import { FakeProvider } from "./providers/fake.ts";
import { setSetting } from "./store.ts";
import type { ProviderRequest } from "./types.ts";

function runs(context: ReturnType<typeof setup>) {
  return context.db.query("select provider, model, outcome, error_kind as errorKind, cost_usd as cost from ai_runs order by rowid").all() as {
    provider: string;
    model: string;
    outcome: string;
    errorKind: string | null;
    cost: number;
  }[];
}

describe("gateway", () => {
  test("runs a task on its tier's model and records usage", async () => {
    const anthropic = new FakeProvider("anthropic").reply("classroom.classify", classifyOutput);
    const context = setup({ providers: [anthropic] });
    const result = await context.gateway.run("classroom.classify", classifyInput);
    expect(result.output).toEqual(classifyOutput);
    expect(result.provider).toBe("anthropic");
    expect(anthropic.calls[0]!.model).toBe("fake-fast");
    expect(anthropic.calls[0]!.effort).toBe("low");
    expect(runs(context)).toMatchObject([{ provider: "anthropic", model: "fake-fast", outcome: "ok" }]);
    expect(result.costUsd).toBeGreaterThan(0);
  });

  test("rejects unknown tasks and bad input before calling a model", async () => {
    const anthropic = new FakeProvider("anthropic");
    const context = setup({ providers: [anthropic] });
    await expect(context.gateway.run("nope", {})).rejects.toMatchObject({ kind: "unknown_task" });
    await expect(context.gateway.run("classroom.classify", { title: 1 })).rejects.toMatchObject({ kind: "invalid_request" });
    expect(anthropic.calls).toHaveLength(0);
  });

  test("refuses input over the task's token limit", async () => {
    const anthropic = new FakeProvider("anthropic").reply("classroom.classify", classifyOutput);
    const context = setup({ providers: [anthropic] });
    const huge = { ...classifyInput, body: "x".repeat(60_000) };
    await expect(context.gateway.run("classroom.classify", huge)).rejects.toMatchObject({ kind: "input_too_large" });
    expect(anthropic.calls).toHaveLength(0);
  });

  test("retries once with feedback when the output fails the spec's check", async () => {
    const badCitation = { ...studyOutput, flashcards: [{ ...studyOutput.flashcards[0]!, citation: { documentId: "doc-9", page: 1 } }] };
    const anthropic = new FakeProvider("anthropic").once("study.guide", badCitation).once("study.guide", studyOutput);
    const context = setup({ providers: [anthropic] });
    const result = await context.gateway.run("study.guide", studyInput);
    expect(result.output).toEqual(studyOutput);
    expect(anthropic.calls).toHaveLength(2);
    expect(anthropic.calls[1]!.sections.at(-1)!.text).toContain("Unknown source doc-9 page 1");
    expect(runs(context).map((run) => run.errorKind)).toEqual(["schema", null]);
    expect(result.runIds).toHaveLength(2);
  });

  test("gives up after a second bad output", async () => {
    const anthropic = new FakeProvider("anthropic").reply("study.guide", { ...studyOutput, sections: [] });
    const context = setup({ providers: [anthropic] });
    await expect(context.gateway.run("study.guide", studyInput)).rejects.toMatchObject({ kind: "schema" });
    expect(anthropic.calls).toHaveLength(2);
  });

  test("falls back to the other provider once on a provider failure", async () => {
    const anthropic = new FakeProvider("anthropic").fail("classroom.classify", new GatewayError("overloaded", "busy"));
    const openai = new FakeProvider("openai").reply("classroom.classify", classifyOutput);
    const context = setup({ providers: [anthropic, openai] });
    const result = await context.gateway.run("classroom.classify", classifyInput);
    expect(result.provider).toBe("openai");
    expect(runs(context).map((run) => [run.provider, run.errorKind])).toEqual([
      ["anthropic", "overloaded"],
      ["openai", null],
    ]);
  });

  test("does not fall back on a bad request or a refusal", async () => {
    for (const kind of ["invalid_request", "refusal"] as const) {
      const anthropic = new FakeProvider("anthropic").fail("classroom.classify", new GatewayError(kind, kind));
      const openai = new FakeProvider("openai").reply("classroom.classify", classifyOutput);
      const context = setup({ providers: [anthropic, openai] });
      await expect(context.gateway.run("classroom.classify", classifyInput)).rejects.toMatchObject({ kind });
      expect(openai.calls).toHaveLength(0);
    }
  });

  test("throws the retryable error when both providers fail", async () => {
    const anthropic = new FakeProvider("anthropic").fail("classroom.classify", new GatewayError("rate_limited", "slow", 5_000));
    const openai = new FakeProvider("openai").fail("classroom.classify", new GatewayError("server", "down"));
    const context = setup({ providers: [anthropic, openai] });
    const error = (await context.gateway.run("classroom.classify", classifyInput).catch((caught) => caught)) as GatewayError;
    expect([error.kind, error.retryable]).toEqual(["server", true]);
  });

  test("uses the other provider when one is over its monthly cap", async () => {
    const anthropic = new FakeProvider("anthropic").reply("chat.turn", chatOutput);
    const openai = new FakeProvider("openai").reply("chat.turn", chatOutput);
    const context = setup({ providers: [anthropic, openai] });
    setSetting(context.db, "ai.monthlyCapUsd", { anthropic: 0 });
    const result = await context.gateway.run("chat.turn", chatInput);
    expect(result.provider).toBe("openai");
    expect(anthropic.calls).toHaveLength(0);
  });

  test("blocks smart work when every provider is over its cap", async () => {
    const anthropic = new FakeProvider("anthropic").reply("chat.turn", chatOutput);
    const context = setup({ providers: [anthropic] });
    setSetting(context.db, "ai.monthlyCapUsd", { anthropic: 0 });
    await expect(context.gateway.run("chat.turn", chatInput)).rejects.toMatchObject({ kind: "budget_blocked" });
  });

  test("turns chat proposals into pending cards", async () => {
    const anthropic = new FakeProvider("anthropic").reply("chat.turn", chatOutput);
    const context = setup({ providers: [anthropic] });
    const result = await context.gateway.run("chat.turn", chatInput);
    expect(result.proposalIds).toHaveLength(2);
    const pending = context.proposals.pending();
    expect(pending.map((card) => [card.kind, card.title])).toEqual([
      ["calendar_block", "Estudar integrais"],
      ["task", "Refazer a Lista 3"],
    ]);
    expect(context.proposals.decide(pending[0]!.id, "accepted")).toBe(true);
    expect(context.proposals.decide(pending[0]!.id, "rejected")).toBe(false);
    expect(context.proposals.markApplied(pending[0]!.id)).toBe(true);
  });

  test("follows the routing setting", async () => {
    const anthropic = new FakeProvider("anthropic").reply("classroom.classify", (request: ProviderRequest) => {
      expect(request.model).toBe("fake-smart");
      return classifyOutput;
    });
    const context = setup({ providers: [anthropic] });
    setSetting(context.db, "ai.routing", { order: ["anthropic"], models: { anthropic: { fast: "fake-smart" } } });
    await context.gateway.run("classroom.classify", classifyInput);
    expect(anthropic.calls).toHaveLength(1);
  });
});
