import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { config } from "./config.ts";
import type { JobResult } from "./jobs.ts";

export const engines = ["codex", "claude"] as const;
export type Engine = (typeof engines)[number];

function command(engine: Engine, prompt: string) {
  if (engine === "codex") return ["codex", "exec", "--skip-git-repo-check", "--sandbox", "workspace-write", prompt];
  return ["claude", "-p", prompt, "--permission-mode", "acceptEdits"];
}

export function engineAvailable(engine: Engine) {
  return Bun.which(engine) !== null;
}

export async function runAgent(id: string, engine: Engine, prompt: string): Promise<JobResult> {
  if (!engineAvailable(engine)) return { status: "failed", error: `${engine} is not installed on this machine` };
  const cwd = join(config.workDir, id);
  mkdirSync(cwd, { recursive: true });
  const proc = Bun.spawn(command(engine, prompt), { cwd, stdout: "pipe", stderr: "pipe", stdin: "ignore" });
  const timer = setTimeout(() => proc.kill(), config.agentTimeoutMs);
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  if (code === 0) return { status: "done", output: stdout.trim() };
  return { status: "failed", output: stdout.trim(), error: (stderr.trim() || `exit code ${code}`).slice(-4000) };
}
