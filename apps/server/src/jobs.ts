import { db, type JobStatus } from "./db.ts";
import { notify } from "./push.ts";

export type JobResult = { status: Exclude<JobStatus, "running">; output?: string; error?: string };

const labels: Record<string, string> = {
  classroom: "Classroom check",
  agent: "Agent run",
};

export function startJob(kind: string, input: string, work: (id: string) => Promise<JobResult>) {
  const id = crypto.randomUUID();
  db.query("insert into jobs (id, kind, status, input, created_at) values (?, ?, 'running', ?, ?)").run(
    id,
    kind,
    input,
    Date.now(),
  );
  void (async () => {
    let result: JobResult;
    try {
      result = await work(id);
    } catch (error) {
      result = { status: "failed", error: error instanceof Error ? error.message : String(error) };
    }
    db.query("update jobs set status = ?, output = ?, error = ?, finished_at = ? where id = ?").run(
      result.status,
      result.output ?? null,
      result.error ?? null,
      Date.now(),
      id,
    );
    const label = labels[kind] ?? kind;
    const body =
      result.status === "done"
        ? "Finished"
        : result.status === "login_required"
          ? "Classroom needs you to sign in again"
          : `Failed: ${result.error ?? "unknown error"}`;
    await notify(label, body, `/#job-${id}`).catch((error) => console.error("notify failed", error));
  })();
  return id;
}

export function recoverInterruptedJobs() {
  db.query("update jobs set status = 'failed', error = 'Server restarted', finished_at = ? where status = 'running'").run(
    Date.now(),
  );
}
