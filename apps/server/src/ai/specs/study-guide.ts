import { z } from "zod";
import type { TaskSpec } from "../types.ts";
import { Citation, contentHash, IsoDateTime } from "./shared.ts";

export const StudyGuideInput = z.object({
  examId: z.string(),
  course: z.string(),
  examTitle: z.string(),
  examAt: IsoDateTime,
  sources: z
    .array(
      z.object({
        documentId: z.string(),
        title: z.string(),
        pages: z.array(z.object({ page: z.number().int(), text: z.string() })).min(1),
      }),
    )
    .min(1),
});
export type StudyGuideInput = z.infer<typeof StudyGuideInput>;

export const StudyGuideOutput = z.object({
  title: z.string(),
  language: z.string(),
  sections: z.array(
    z.object({
      heading: z.string(),
      summary: z.string(),
      keyPoints: z.array(z.string()),
      citations: z.array(Citation),
    }),
  ),
  flashcards: z.array(
    z.object({
      front: z.string(),
      back: z.string(),
      citation: Citation,
    }),
  ),
  gaps: z.array(z.string()),
});
export type StudyGuideOutput = z.infer<typeof StudyGuideOutput>;

export function citationIssues(output: StudyGuideOutput, input: StudyGuideInput) {
  const known = new Set(input.sources.flatMap((source) => source.pages.map((page) => `${source.documentId}#${page.page}`)));
  const cited = [
    ...output.sections.flatMap((section) => section.citations),
    ...output.flashcards.map((card) => card.citation),
  ];
  const issues = cited
    .filter((citation) => !known.has(`${citation.documentId}#${citation.page}`))
    .map((citation) => `Unknown source ${citation.documentId} page ${citation.page}`);
  if (output.sections.length === 0) issues.push("The guide has no sections");
  if (output.flashcards.length === 0) issues.push("The guide has no flashcards");
  for (const section of output.sections) {
    if (section.citations.length === 0) issues.push(`Section "${section.heading}" cites nothing`);
  }
  return issues;
}

export const studyGuide: TaskSpec<StudyGuideInput, StudyGuideOutput> = {
  id: "study.guide",
  version: 1,
  engine: "llm",
  tier: "deep",
  effort: "medium",
  lane: "llm",
  system: [
    "You write a study guide and flashcards for one exam from the course material provided.",
    "Write in the language of the material.",
    "Cover only what the material covers. Every section and every flashcard cites the document id and page it came from, using the page numbers shown.",
    "Aim for 4 to 8 sections and 15 to 30 flashcards; each flashcard tests one idea.",
    "List in gaps any exam topic the material mentions but does not explain.",
  ].join("\n"),
  input: StudyGuideInput,
  output: StudyGuideOutput,
  render: (input) => [
    { text: `Course: ${input.course}\nExam: ${input.examTitle}\nExam date: ${input.examAt}` },
    ...input.sources.map((source) => ({
      text: [`Document ${source.documentId}: ${source.title}`, ...source.pages.map((page) => `[page ${page.page}]\n${page.text}`)].join(
        "\n\n",
      ),
      untrusted: { source: "course-material", id: source.documentId },
    })),
  ],
  check: citationIssues,
  budget: { maxInputTokens: 120_000, maxOutputTokens: 32_000, maxCostUsd: 2.5 },
  approval: "none",
  timeoutMs: 15 * 60 * 1000,
  idempotencyKey: (input) =>
    `study.guide:${input.examId}:${contentHash(...input.sources.flatMap((source) => [source.documentId, ...source.pages.map((page) => page.text)]))}`,
};
