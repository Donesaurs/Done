import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AskEvent, AskRequest } from "@done/contracts";

const dir = mkdtempSync(join(tmpdir(), "done-ask-"));
process.env.DONE_DATA_DIR = dir;
const { ask } = await import("./ask.ts");
const { FakeEngine } = await import("./fake.ts");
const { EngineError } = await import("./engine.ts");
const { listHistory, setSaved, todayStats } = await import("./history.ts");
const { outputSchemaFor } = await import("./prompts.ts");

afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function collect(engine: InstanceType<typeof FakeEngine>, req: AskRequest) {
  const events: AskEvent[] = [];
  for await (const e of ask(engine, req)) events.push(e);
  return events;
}

const say = {
  term: "abestalhado",
  register: "informal",
  summary: "Depende do sentido.",
  senses: [{ title: "Silly", hint: "bobo", options: [{ text: "goofy", tone: "Playful", example: "Stop being goofy.", closest: true }] }],
  avoid: null,
};

describe("ask", () => {
  test("streams plain answers and stores them", async () => {
    const engine = new FakeEngine(() => "Merge keeps history; rebase rewrites it.");
    const events = await collect(engine, { text: "rebase vs merge?" });
    expect(events[0]).toMatchObject({ type: "start", mode: "ask" });
    const streamed = events.filter((e) => e.type === "delta").map((e) => (e as { text: string }).text).join("");
    expect(streamed).toBe("Merge keeps history; rebase rewrites it.");
    expect(events.at(-2)).toEqual({ type: "result", result: { mode: "ask", text: "Merge keeps history; rebase rewrites it." } });
    expect(events.at(-1)).toMatchObject({ type: "done", metrics: { engine: "fake", inputTokens: 10 } });
    expect(engine.calls[0]!.outputSchema).toBeUndefined();
    expect(listHistory({ q: "rebase" })[0]).toMatchObject({ mode: "ask", preview: "Merge keeps history; rebase rewrites it." });
  });

  test("detects say mode, sends a schema and parses the structured answer", async () => {
    const engine = new FakeEngine(() => JSON.stringify(say));
    const events = await collect(engine, { text: "como digo abestalhado em inglês?" });
    expect(events[0]).toMatchObject({ mode: "say" });
    expect(events.filter((e) => e.type === "delta").map((e) => (e as { text: string }).text).join("")).toBe(JSON.stringify(say));
    expect(engine.calls[0]!.outputSchema).toEqual(outputSchemaFor("say")!);
    expect(events.find((e) => e.type === "result")).toEqual({ type: "result", result: { mode: "say", data: say } });
  });

  test("fix uses the selection, not the command", async () => {
    const engine = new FakeEngine(() => JSON.stringify({ text: "I haven't had time.", changes: [{ from: "didn't had", to: "haven't had", why: "presente perfeito" }] }));
    const events = await collect(engine, { text: "fix", selection: { text: "I didn't had time.", app: "Slack" } });
    expect(events[0]).toMatchObject({ mode: "fix" });
    expect(engine.calls[0]!.prompt).toContain("I didn't had time.");
    expect(engine.calls[0]!.prompt).toContain("<selection>");
  });

  test("follow-ups reuse the thread of the earlier answer", async () => {
    const engine = new FakeEngine(() => "answer");
    const first = await collect(engine, { text: "what is a monad?" });
    const firstId = (first.at(-1) as { id: string }).id;
    await collect(engine, { text: "shorter please", followUpOf: firstId });
    expect(engine.calls[1]!.threadId).toBe("thread-1");
  });

  test("bad structured output becomes a friendly error and is recorded", async () => {
    const engine = new FakeEngine(() => "not json");
    const events = await collect(engine, { text: "nitpick" });
    expect(events.at(-1)).toEqual({ type: "error", message: "The answer came back in an unexpected shape. Try again." });
    expect(listHistory({ q: "nitpick" })[0]!.error).toBeTruthy();
  });

  test("engine errors map to plain messages", async () => {
    const engine = new FakeEngine(() => new EngineError("429 usage limit", "rate_limited"));
    const events = await collect(engine, { text: "hello there friend, how are you" });
    expect(events.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("plan limit") });
  });

  test("saved items and today's stats", async () => {
    const item = listHistory({ q: "abestalhado" })[0]!;
    setSaved(item.id, true);
    expect(listHistory({ saved: true }).map((i) => i.id)).toEqual([item.id]);
    const s = todayStats(0);
    expect(s.questions).toBeGreaterThanOrEqual(4);
    expect(s.tokens).toBeGreaterThan(0);
  });
});
