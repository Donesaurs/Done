import { z } from "zod";

export const IsoDateTime = z.iso.datetime({ offset: true });
export const IsoDate = z.iso.date();

export const Citation = z.object({
  documentId: z.string(),
  page: z.number().int(),
});
export type Citation = z.infer<typeof Citation>;

export function contentHash(...parts: string[]) {
  const hasher = new Bun.CryptoHasher("sha256");
  for (const part of parts) {
    hasher.update(part);
    hasher.update("\u0000");
  }
  return hasher.digest("hex").slice(0, 16);
}

export function lines(items: string[], empty = "none") {
  return items.length > 0 ? items.map((item) => `- ${item}`).join("\n") : empty;
}
