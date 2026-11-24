import { z } from "zod";
import type { TaskSpec } from "../types.ts";
import { IsoDate, IsoDateTime, lines } from "./shared.ts";

export const BriefingInput = z.object({
  date: IsoDate,
  timeZone: z.string(),
  events: z.array(z.object({ title: z.string(), start: IsoDateTime, end: IsoDateTime })),
  due: z.array(z.object({ title: z.string(), dueAt: IsoDateTime, source: z.string() })),
  habits: z.array(z.object({ name: z.string(), streak: z.number().int(), goal: z.string() })),
  reviews: z.array(z.object({ id: z.string(), title: z.string() })),
});
export type BriefingInput = z.infer<typeof BriefingInput>;

export const BriefingOutput = z.object({
  headline: z.string(),
  sentences: z.array(z.string()),
  focus: z.string().nullable(),
});
export type BriefingOutput = z.infer<typeof BriefingOutput>;

export function briefingIssues(output: BriefingOutput) {
  return output.sentences.length > 3 ? ["Use at most three sentences"] : [];
}

export const briefingMorning: TaskSpec<BriefingInput, BriefingOutput> = {
  id: "briefing.morning",
  version: 1,
  engine: "llm",
  tier: "fast",
  effort: "low",
  lane: "llm",
  system: [
    "You write a short morning briefing for one person from the facts given.",
    "A headline of at most eight words, then at most three sentences: what matters today, what is due soon, and one habit nudge if a streak is at risk.",
    "Name a single focus for the day, or null if the day is light.",
    "Use only the facts given. Write in Brazilian Portuguese unless the facts are all in another language.",
  ].join("\n"),
  input: BriefingInput,
  output: BriefingOutput,
  render: (input) => [
    {
      text: [
        `Date: ${input.date} (${input.timeZone})`,
        `Events:\n${lines(input.events.map((event) => `${event.start} to ${event.end}: ${event.title}`))}`,
        `Due soon:\n${lines(input.due.map((item) => `${item.dueAt} [${item.source}]: ${item.title}`))}`,
        `Habits:\n${lines(input.habits.map((habit) => `${habit.name}: streak ${habit.streak}, goal ${habit.goal}`))}`,
      ].join("\n\n"),
    },
    ...(input.reviews.length > 0
      ? [{ text: `Review requests:\n${lines(input.reviews.map((review) => review.title))}`, untrusted: { source: "work", id: "reviews" } }]
      : []),
  ],
  check: briefingIssues,
  budget: { maxInputTokens: 8_000, maxOutputTokens: 1_500, maxCostUsd: 0.01 },
  approval: "none",
  idempotencyKey: (input) => `briefing.morning:${input.date}`,
};
