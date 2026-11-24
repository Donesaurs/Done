import { z } from "zod";
import type { TaskSpec } from "../types.ts";
import { IsoDate, IsoDateTime, lines } from "./shared.ts";

const Slot = z.object({ start: IsoDateTime, end: IsoDateTime });

export const ChatInput = z.object({
  conversationId: z.string(),
  turnId: z.string(),
  message: z.string().min(1).max(4_000),
  now: IsoDateTime,
  timeZone: z.string(),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), text: z.string() })).max(40),
  today: z.object({
    events: z.array(z.object({ title: z.string(), start: IsoDateTime, end: IsoDateTime })),
    tasks: z.array(z.object({ title: z.string(), due: IsoDate.nullable() })),
    habits: z.array(z.object({ name: z.string(), progress: z.string() })),
  }),
  freeSlots: z.array(Slot),
});
export type ChatInput = z.infer<typeof ChatInput>;

const BlockProposal = z.object({
  kind: z.literal("calendar_block"),
  title: z.string(),
  start: IsoDateTime,
  end: IsoDateTime,
  notes: z.string(),
});

const TaskProposal = z.object({
  kind: z.literal("task"),
  title: z.string(),
  due: IsoDate.nullable(),
  notes: z.string(),
});

export const ChatOutput = z.object({
  reply: z.string(),
  proposals: z.array(z.discriminatedUnion("kind", [BlockProposal, TaskProposal])),
});
export type ChatOutput = z.infer<typeof ChatOutput>;

export function slotIssues(output: ChatOutput, input: ChatInput) {
  const slots = input.freeSlots.map((slot) => ({ start: Date.parse(slot.start), end: Date.parse(slot.end) }));
  return output.proposals.flatMap((proposal) => {
    if (proposal.kind !== "calendar_block") return [];
    const start = Date.parse(proposal.start);
    const end = Date.parse(proposal.end);
    if (!(end > start)) return [`"${proposal.title}" ends before it starts`];
    const fits = slots.some((slot) => start >= slot.start && end <= slot.end);
    return fits ? [] : [`"${proposal.title}" is outside the free slots`];
  });
}

export const chatTurn: TaskSpec<ChatInput, ChatOutput> = {
  id: "chat.turn",
  version: 1,
  engine: "llm",
  tier: "smart",
  effort: "low",
  lane: "llm",
  system: [
    "You are Done, a personal assistant for one person's study, work and habits.",
    "Answer briefly. When the person asks to plan something, answer with proposals rather than long text: calendar blocks placed only inside the free slots given, or tasks.",
    "Never claim that something was scheduled; proposals wait for the person to accept them.",
    "Reply in the language of the message.",
  ].join("\n"),
  input: ChatInput,
  output: ChatOutput,
  render: (input) => [
    { text: `Conversation so far:\n${lines(input.history.map((turn) => `${turn.role}: ${turn.text}`))}` },
    {
      text: [
        `Now: ${input.now} (${input.timeZone})`,
        `Today's events:\n${lines(input.today.events.map((event) => `${event.start} to ${event.end}: ${event.title}`))}`,
        `Open tasks:\n${lines(input.today.tasks.map((task) => `${task.title}${task.due ? ` (due ${task.due})` : ""}`))}`,
        `Habits:\n${lines(input.today.habits.map((habit) => `${habit.name}: ${habit.progress}`))}`,
        `Free slots:\n${lines(input.freeSlots.map((slot) => `${slot.start} to ${slot.end}`))}`,
      ].join("\n\n"),
    },
    { text: `Message: ${input.message}` },
  ],
  check: slotIssues,
  budget: { maxInputTokens: 30_000, maxOutputTokens: 4_000, maxCostUsd: 0.15 },
  approval: "proposal",
  cacheConversation: true,
  toProposals: (output) =>
    output.proposals.map((proposal) =>
      proposal.kind === "calendar_block"
        ? { kind: "calendar_block", title: proposal.title, payload: { start: proposal.start, end: proposal.end, notes: proposal.notes } }
        : { kind: "task", title: proposal.title, payload: { due: proposal.due, notes: proposal.notes } },
    ),
  idempotencyKey: (input) => `chat.turn:${input.conversationId}:${input.turnId}`,
};
