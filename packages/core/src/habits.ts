import type { HabitEntry, HabitId, HabitTotal } from "@done/contracts";

export type HabitDefinition = {
  id: HabitId;
  label: string;
  unit: string;
  goal: number;
  step: number;
};

export const habits: Record<HabitId, HabitDefinition> = {
  water: { id: "water", label: "Water", unit: "ml", goal: 2500, step: 250 },
  sleep: { id: "sleep", label: "Sleep", unit: "min", goal: 480, step: 30 },
  meals: { id: "meals", label: "Meals", unit: "meal", goal: 3, step: 1 },
  move: { id: "move", label: "Move", unit: "min", goal: 30, step: 10 },
};

export function totalsFor(entries: HabitEntry[]): HabitTotal[] {
  return Object.values(habits).map((def) => ({
    habit: def.id,
    total: entries.filter((entry) => entry.habit === def.id).reduce((sum, entry) => sum + entry.amount, 0),
    goal: def.goal,
    unit: def.unit,
  }));
}

export function progress(total: HabitTotal) {
  return total.goal > 0 ? Math.min(total.total / total.goal, 1) : 0;
}

export function formatAmount(habit: HabitId, amount: number) {
  if (habit === "water") return amount >= 1000 ? `${+(amount / 1000).toFixed(2)} L` : `${amount} ml`;
  if (habit === "sleep") return `${Math.floor(amount / 60)}h ${String(amount % 60).padStart(2, "0")}`;
  if (habit === "meals") return `${amount} / ${habits.meals.goal}`;
  return `${amount} min`;
}

export function dayKey(at: number, timeZone: string) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}
