import { z } from "zod";

export const habitIds = ["water", "sleep", "meals", "move"] as const;
export const HabitId = z.enum(habitIds);
export type HabitId = z.infer<typeof HabitId>;

export const LogHabitInput = z.object({
  habit: HabitId,
  amount: z.number().positive().max(100000),
  source: z.enum(["desktop", "desktop-hotkey", "desktop-tray", "mobile", "mobile-widget", "assistant"]).default("desktop"),
});
export type LogHabitInput = z.infer<typeof LogHabitInput>;

export const HabitEntry = z.object({
  id: z.string(),
  habit: HabitId,
  amount: z.number(),
  source: z.string(),
  at: z.number(),
});
export type HabitEntry = z.infer<typeof HabitEntry>;

export const HabitTotal = z.object({
  habit: HabitId,
  total: z.number(),
  goal: z.number(),
  unit: z.string(),
});
export type HabitTotal = z.infer<typeof HabitTotal>;

export const TodayHabits = z.object({
  date: z.string(),
  totals: z.array(HabitTotal),
  entries: z.array(HabitEntry),
});
export type TodayHabits = z.infer<typeof TodayHabits>;

export const LogHabitResult = z.object({
  entry: HabitEntry,
  today: TodayHabits,
});
export type LogHabitResult = z.infer<typeof LogHabitResult>;
export * from "./ask.ts";
