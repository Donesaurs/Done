import { describe, expect, test } from "bun:test";
import { detectMode } from "./ask-mode.ts";

describe("detectMode", () => {
  test.each([
    ["tr: vou me atrasar 10 min", false, "translate", "vou me atrasar 10 min"],
    ["traduz: good morning", false, "translate", "good morning"],
    ["define: nitpick", false, "word", "nitpick"],
    ["nitpick", false, "word", "nitpick"],
    ["split hairs", false, "word", "split hairs"],
    ["como digo “abestalhado” em inglês?", false, "say", "como digo “abestalhado” em inglês?"],
    ["how do I say cobrar in a meeting", false, "say", "how do I say cobrar in a meeting"],
    ["fix", true, "fix", "fix"],
    ["corrige", true, "fix", "corrige"],
    ["translate", true, "translate", "translate"],
    ["o que significa?", true, "word", "o que significa?"],
    ["what's the difference between rebase and merge?", false, "ask", "what's the difference between rebase and merge?"],
    ["que horas são em Lisboa", false, "ask", "que horas são em Lisboa"],
    ["você", false, "ask", "você"],
    ["summarize this", true, "ask", "summarize this"],
  ] as const)("%p (selection %p) → %p", (input, selection, mode, text) => {
    expect(detectMode(input, selection)).toEqual({ mode, text });
  });
});
