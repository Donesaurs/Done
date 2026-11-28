export function parsePartialJson(raw: string): unknown {
  const start = raw.indexOf("{");
  if (start < 0) return null;
  const text = raw.slice(start);
  try {
    return JSON.parse(text);
  } catch {}

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastSafe = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (inString) {
      if (escaped) escaped = false;
      else if (c === "\\") escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") stack.pop();
    else if (c === ",") lastSafe = i;
  }

  const close = (body: string, open: string[]) => body + open.slice().reverse().join("");
  const attempts: string[] = [];
  let body = text;
  if (inString) body += '"';
  attempts.push(close(body, stack));
  if (lastSafe > 0) {
    const cut = text.slice(0, lastSafe);
    const cutStack: string[] = [];
    let s = false;
    let e = false;
    for (const c of cut) {
      if (s) {
        if (e) e = false;
        else if (c === "\\") e = true;
        else if (c === '"') s = false;
        continue;
      }
      if (c === '"') s = true;
      else if (c === "{" || c === "[") cutStack.push(c === "{" ? "}" : "]");
      else if (c === "}" || c === "]") cutStack.pop();
    }
    attempts.push(close(cut, cutStack));
  }
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt.replace(/,\s*([}\]])/g, "$1").replace(/:\s*([}\]])/g, ": null$1"));
    } catch {}
  }
  return null;
}
