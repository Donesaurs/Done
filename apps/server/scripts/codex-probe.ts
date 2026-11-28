type Pending = { resolve: (v: unknown) => void; reject: (e: unknown) => void };

const proc = Bun.spawn(["codex", "app-server"], { stdin: "pipe", stdout: "pipe", stderr: "ignore" });
const pending = new Map<number, Pending>();
const listeners: ((msg: { method: string; params: any }) => void)[] = [];
let nextId = 1;

function send(obj: unknown) {
  proc.stdin.write(JSON.stringify(obj) + "\n");
  proc.stdin.flush();
}

function request<T = any>(method: string, params: unknown): Promise<T> {
  const id = nextId++;
  send({ jsonrpc: "2.0", id, method, params });
  return new Promise((resolve, reject) => pending.set(id, { resolve: resolve as (v: unknown) => void, reject }));
}

(async () => {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of proc.stdout) {
    buffer += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      if (msg.id != null && pending.has(msg.id)) {
        const p = pending.get(msg.id)!;
        pending.delete(msg.id);
        msg.error ? p.reject(msg.error) : p.resolve(msg.result);
      } else if (msg.method) {
        if (msg.id != null) send({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "not supported" } });
        for (const l of listeners) l(msg);
      }
    }
  }
})();

const instructions =
  "You are Done, a fast personal assistant for a Brazilian developer who writes in English at work. Answer briefly. Never run commands or edit files.";

const t0 = performance.now();
await request("initialize", { clientInfo: { name: "done", title: "Done", version: "0.0.1" }, capabilities: { experimentalApi: true, requestAttestation: false } });
send({ jsonrpc: "2.0", method: "initialized" });
const ready = performance.now();

const models = await request("model/list", {}).catch((e) => ({ error: e }));
const limits = await request("account/rateLimits/read", {}).catch((e) => ({ error: e }));

async function ask(label: string, threadParams: Record<string, unknown>, turnParams: Record<string, unknown>, text: string) {
  const start = performance.now();
  const thread = await request("thread/start", { ephemeral: true, sandbox: "read-only", approvalPolicy: "never", cwd: "/tmp", ...threadParams });
  const threadId = thread.thread.id;
  let first = 0;
  let out = "";
  let usage: any = null;
  const done = new Promise<void>((resolve) => {
    listeners.push((m) => {
      if (m.params?.threadId !== threadId) return;
      if (m.method === "item/agentMessage/delta") {
        if (!first) first = performance.now();
        out += m.params.delta;
      }
      if (m.method === "thread/tokenUsage/updated") usage = m.params.tokenUsage.last;
      if (m.method === "turn/completed") resolve();
    });
  });
  await request("turn/start", { threadId, input: [{ type: "text", text, text_elements: [] }], ...turnParams });
  await done;
  const end = performance.now();
  return {
    label,
    threadStartMs: Math.round(performance.now() - start),
    firstTokenMs: first ? Math.round(first - start) : null,
    totalMs: Math.round(end - start),
    usage,
    answer: out.slice(0, 160),
  };
}

const q = "Translate to natural English, one casual version only: vou me atrasar uns 10 minutos, pode começar sem mim";
const results = [];
results.push(await ask("default instructions", {}, {}, q));
results.push(await ask("short instructions", { baseInstructions: instructions }, {}, q));
results.push(await ask("short + low effort", { baseInstructions: instructions }, { effort: "low" }, q));
results.push(await ask("short + low effort (warm)", { baseInstructions: instructions }, { effort: "low" }, "Como digo 'abestalhado' em inglês? Duas opções com exemplo."));

console.log(JSON.stringify({ startupMs: Math.round(ready - t0), models: JSON.stringify(models).slice(0, 600), limits: JSON.stringify(limits).slice(0, 700), results }, null, 2));
proc.kill();
process.exit(0);
export {};
