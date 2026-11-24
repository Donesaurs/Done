import type { HabitEntry, LogHabitInput, TodayHabits } from "@done/contracts";
import { dayKey, totalsFor } from "@done/core";
import { db } from "./db.ts";

export function safeTimeZone(value: string | null | undefined) {
  try {
    if (value) {
      new Intl.DateTimeFormat("en-CA", { timeZone: value });
      return value;
    }
  } catch {}
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function today(timeZone: string): TodayHabits {
  const day = dayKey(Date.now(), timeZone);
  const entries = db
    .query("select id, habit, amount, source, at from habit_logs where day = ? order by at desc")
    .all(day) as HabitEntry[];
  return { date: day, totals: totalsFor(entries), entries };
}

export function logHabit(input: LogHabitInput, timeZone: string) {
  const at = Date.now();
  const entry: HabitEntry = { id: crypto.randomUUID(), habit: input.habit, amount: input.amount, source: input.source, at };
  db.query("insert into habit_logs (id, habit, amount, source, day, at) values (?, ?, ?, ?, ?, ?)").run(
    entry.id,
    entry.habit,
    entry.amount,
    entry.source,
    dayKey(at, timeZone),
    at,
  );
  return { entry, today: today(timeZone) };
}

export function removeLog(id: string, timeZone: string) {
  db.query("delete from habit_logs where id = ?").run(id);
  return today(timeZone);
}
