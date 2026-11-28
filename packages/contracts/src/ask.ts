import { z } from "zod";

export const askModes = ["ask", "translate", "word", "say", "fix"] as const;
export const AskMode = z.enum(askModes);
export type AskMode = z.infer<typeof AskMode>;

export const fixTones = ["neutral", "friendlier", "shorter"] as const;
export const FixTone = z.enum(fixTones);
export type FixTone = z.infer<typeof FixTone>;

export const AskRequest = z.object({
  text: z.string().trim().min(1).max(4000),
  mode: AskMode.optional(),
  selection: z
    .object({
      text: z.string().min(1).max(8000),
      app: z.string().max(100).optional(),
    })
    .optional(),
  tone: FixTone.optional(),
  followUpOf: z.string().optional(),
});
export type AskRequest = z.infer<typeof AskRequest>;

export const TranslateResult = z.strictObject({
  direction: z.enum(["pt-en", "en-pt"]),
  versions: z.array(z.strictObject({ label: z.string(), text: z.string() })).min(1).max(3),
  note: z.string().nullable(),
});
export type TranslateResult = z.infer<typeof TranslateResult>;

export const WordResult = z.strictObject({
  term: z.string(),
  ipa: z.string().nullable(),
  partOfSpeech: z.string(),
  meaning: z.string(),
  closestPortuguese: z.string().nullable(),
  examples: z.array(z.string()).min(1).max(3),
  similar: z.array(z.string()).max(4),
  tip: z.string().nullable(),
});
export type WordResult = z.infer<typeof WordResult>;

export const SayResult = z.strictObject({
  term: z.string(),
  register: z.string(),
  summary: z.string(),
  senses: z
    .array(
      z.strictObject({
        title: z.string(),
        hint: z.string(),
        options: z
          .array(z.strictObject({ text: z.string(), tone: z.string(), example: z.string(), closest: z.boolean() }))
          .min(1)
          .max(4),
      }),
    )
    .min(1)
    .max(3),
  avoid: z.string().nullable(),
});
export type SayResult = z.infer<typeof SayResult>;

export const FixResult = z.strictObject({
  text: z.string(),
  changes: z.array(z.strictObject({ from: z.string(), to: z.string(), why: z.string() })).max(6),
});
export type FixResult = z.infer<typeof FixResult>;

export const AskResult = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("ask"), text: z.string() }),
  z.object({ mode: z.literal("translate"), data: TranslateResult }),
  z.object({ mode: z.literal("word"), data: WordResult }),
  z.object({ mode: z.literal("say"), data: SayResult }),
  z.object({ mode: z.literal("fix"), data: FixResult }),
]);
export type AskResult = z.infer<typeof AskResult>;

export const AskMetrics = z.object({
  engine: z.string(),
  model: z.string().nullable(),
  firstTokenMs: z.number().nullable(),
  totalMs: z.number(),
  inputTokens: z.number(),
  cachedInputTokens: z.number(),
  outputTokens: z.number(),
});
export type AskMetrics = z.infer<typeof AskMetrics>;

export const AskEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), id: z.string(), mode: AskMode }),
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("result"), result: AskResult }),
  z.object({ type: z.literal("done"), id: z.string(), metrics: AskMetrics }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);
export type AskEvent = z.infer<typeof AskEvent>;

export const HistoryItem = z.object({
  id: z.string(),
  at: z.number(),
  mode: AskMode,
  input: z.string(),
  selection: z.string().nullable(),
  preview: z.string(),
  result: AskResult.nullable(),
  saved: z.boolean(),
  metrics: AskMetrics.nullable(),
  error: z.string().nullable(),
});
export type HistoryItem = z.infer<typeof HistoryItem>;

export const RateLimitWindow = z.object({ usedPercent: z.number(), windowMinutes: z.number().nullable(), resetsAt: z.number().nullable() });

export const AskStats = z.object({
  today: z.object({ questions: z.number(), avgTotalMs: z.number().nullable(), avgFirstTokenMs: z.number().nullable(), tokens: z.number() }),
  plan: z
    .object({
      planType: z.string().nullable(),
      shortWindow: RateLimitWindow.nullable(),
      weekly: RateLimitWindow.nullable(),
      checkedAt: z.number(),
    })
    .nullable(),
  engine: z.object({ name: z.string(), ready: z.boolean(), error: z.string().nullable() }),
});
export type AskStats = z.infer<typeof AskStats>;
