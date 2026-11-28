export type DetectedMode = "ask" | "translate" | "word" | "say" | "fix";

export type Detection = { mode: DetectedMode; text: string };

const prefixes: [RegExp, DetectedMode][] = [
  [/^(tr|translate|traduz(ir)?|tradução|traducao)\s*:\s*/i, "translate"],
  [/^(define|def|word|palavra)\s*:\s*/i, "word"],
  [/^(say|diz|dizer)\s*:\s*/i, "say"],
  [/^(fix|corrige|corrigir)\s*:\s*/i, "fix"],
  [/^(ask|q)\s*:\s*/i, "ask"],
];

const sayPatterns = [
  /^como (eu )?(digo|falo|se diz|se fala|posso dizer|dizer)\b/i,
  /\bem ingl[eê]s\??$/i,
  /^how (do i|to|can i|would you) say\b/i,
];

const fixCommands = /^(fix|corrige|corrigir|corrija|melhora|melhore|revisa|revise|fix this|fix it|fix my english)[.!]?$/i;
const translateCommands = /^(tr|translate|traduz|traduza|traduzir|tradução|traducao)[.!]?$/i;
const defineCommands = /^(define|o que (é|e|significa)( isso)?\??|what does (this|it) mean\??)$/i;

const latinWord = /^[a-z][a-z'’-]*( [a-z][a-z'’-]*){0,2}$/i;
const portugueseHint = /[ãõçáéíóúâêôà]|\b(que|não|nao|você|voce|pra|para|com|uma|um|está|esta|tá|ta|eu|ele|ela)\b/i;

export function detectMode(input: string, hasSelection = false): Detection {
  const text = input.trim();
  for (const [pattern, mode] of prefixes) {
    if (pattern.test(text)) return { mode, text: text.replace(pattern, "").trim() };
  }
  if (hasSelection) {
    if (fixCommands.test(text)) return { mode: "fix", text };
    if (translateCommands.test(text)) return { mode: "translate", text };
    if (defineCommands.test(text)) return { mode: "word", text };
  }
  if (sayPatterns.some((p) => p.test(text))) return { mode: "say", text };
  if (!hasSelection && latinWord.test(text) && !portugueseHint.test(text)) return { mode: "word", text };
  return { mode: "ask", text };
}
