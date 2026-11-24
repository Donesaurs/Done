import { Database } from "bun:sqlite";
import type { BudgetNotifier } from "./budget.ts";
import { createAiRuntime } from "./index.ts";
import { FakeProvider } from "./providers/fake.ts";
import type { Routing } from "./routing.ts";
import { setSetting } from "./store.ts";
import type { BriefingInput, BriefingOutput } from "./specs/briefing-morning.ts";
import type { ChatInput, ChatOutput } from "./specs/chat-turn.ts";
import type { ClassifyInput, ClassifyOutput } from "./specs/classroom-classify.ts";
import type { StudyGuideInput, StudyGuideOutput } from "./specs/study-guide.ts";

export const fakeRouting: Routing = {
  order: ["anthropic", "openai"],
  models: {
    anthropic: { fast: "fake-fast", smart: "fake-smart", deep: "fake-deep" },
    openai: { fast: "fake-fast", smart: "fake-smart", deep: "fake-deep" },
  },
};

export const classifyInput: ClassifyInput = {
  courseName: "Cálculo II",
  itemId: "item-1",
  title: "Prova 2",
  body: "A prova 2 será na quinta-feira às 18h e cobre integrais duplas.",
  postedAt: "2026-11-23T10:00:00-03:00",
  timeZone: "America/Sao_Paulo",
  attachments: [],
};

export const classifyOutput: ClassifyOutput = {
  kind: "exam",
  title: "Prova 2",
  dueAt: null,
  examAt: "2026-11-26T18:00:00-03:00",
  topics: ["integrais duplas"],
  language: "pt-BR",
  summary: "Prova 2 na quinta às 18h sobre integrais duplas.",
  suspiciousInstructions: false,
};

export const studyInput: StudyGuideInput = {
  examId: "exam-1",
  course: "Cálculo II",
  examTitle: "Prova 2",
  examAt: "2026-11-26T18:00:00-03:00",
  sources: [
    {
      documentId: "doc-1",
      title: "Lista de integrais",
      pages: [
        { page: 1, text: "Integrais duplas em regiões retangulares." },
        { page: 2, text: "Mudança de ordem de integração." },
      ],
    },
  ],
};

export const studyOutput: StudyGuideOutput = {
  title: "Guia da Prova 2",
  language: "pt-BR",
  sections: [
    {
      heading: "Integrais duplas",
      summary: "Como integrar em regiões retangulares.",
      keyPoints: ["Teorema de Fubini"],
      citations: [{ documentId: "doc-1", page: 1 }],
    },
  ],
  flashcards: [{ front: "O que diz Fubini?", back: "A ordem pode ser trocada.", citation: { documentId: "doc-1", page: 2 } }],
  gaps: [],
};

export const briefingInput: BriefingInput = {
  date: "2026-11-24",
  timeZone: "America/Sao_Paulo",
  events: [{ title: "Aula de Cálculo", start: "2026-11-24T08:00:00-03:00", end: "2026-11-24T10:00:00-03:00" }],
  due: [{ title: "Lista 3", dueAt: "2026-11-25T23:59:00-03:00", source: "classroom" }],
  habits: [{ name: "water", streak: 4, goal: "2 L" }],
  reviews: [{ id: "pr-1", title: "Fix login redirect" }],
};

export const briefingOutput: BriefingOutput = {
  headline: "Aula cedo, lista amanhã",
  sentences: ["Aula de Cálculo às 8h.", "A Lista 3 vence amanhã à noite."],
  focus: "Lista 3",
};

export const chatInput: ChatInput = {
  conversationId: "conv-1",
  turnId: "turn-1",
  message: "Preciso estudar para a prova de quinta às 18h",
  now: "2026-11-24T07:30:00-03:00",
  timeZone: "America/Sao_Paulo",
  history: [],
  today: { events: [], tasks: [], habits: [] },
  freeSlots: [
    { start: "2026-11-24T14:00:00-03:00", end: "2026-11-24T17:00:00-03:00" },
    { start: "2026-11-25T09:00:00-03:00", end: "2026-11-25T12:00:00-03:00" },
  ],
};

export const chatOutput: ChatOutput = {
  reply: "Sugiro dois blocos de estudo.",
  proposals: [
    { kind: "calendar_block", title: "Estudar integrais", start: "2026-11-24T14:00:00-03:00", end: "2026-11-24T15:30:00-03:00", notes: "Fubini" },
    { kind: "task", title: "Refazer a Lista 3", due: "2026-11-25", notes: "" },
  ],
};

export function clock(start = Date.parse("2026-11-24T10:00:00Z")) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}

export function setup(options: { providers?: FakeProvider[]; routing?: Routing } = {}) {
  const db = new Database(":memory:");
  const time = clock();
  const notices: Parameters<BudgetNotifier>[0][] = [];
  const providers = options.providers ?? [new FakeProvider("anthropic")];
  const runtime = createAiRuntime({
    db,
    timeZone: "America/Sao_Paulo",
    providers,
    notify: (notice) => notices.push(notice),
    now: time.now,
    queue: { random: () => 1, backoffBaseMs: 1_000 },
  });
  setSetting(db, "ai.routing", options.routing ?? fakeRouting);
  return { db, time, notices, providers, ...runtime };
}
