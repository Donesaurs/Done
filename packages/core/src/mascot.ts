export const mascotStates = ["idle", "cheer", "celebrate", "sleepy", "curious", "nudge"] as const;
export type MascotState = (typeof mascotStates)[number];

export type MascotEvent =
  | { type: "habit-logged"; reachedGoal: boolean }
  | { type: "day-cleared" }
  | { type: "assistant-working" }
  | { type: "due-soon" }
  | { type: "evening" }
  | { type: "settle" };

export function nextMascotState(event: MascotEvent): MascotState {
  switch (event.type) {
    case "habit-logged":
      return event.reachedGoal ? "cheer" : "idle";
    case "day-cleared":
      return "celebrate";
    case "assistant-working":
      return "curious";
    case "due-soon":
      return "nudge";
    case "evening":
      return "sleepy";
    case "settle":
      return "idle";
  }
}

const fallbacks: Partial<Record<MascotState, MascotState>> = { celebrate: "cheer" };

export function resolveMascotState(available: readonly MascotState[], wanted: MascotState): MascotState {
  if (available.includes(wanted)) return wanted;
  const fallback = fallbacks[wanted];
  if (fallback && available.includes(fallback)) return fallback;
  return "idle";
}
