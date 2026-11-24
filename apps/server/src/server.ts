import { existsSync } from "node:fs";
import { cpus, freemem, loadavg, totalmem, uptime as systemUptime } from "node:os";
import { basename, join, normalize } from "node:path";
import { cors } from "@elysiajs/cors";
import { LogHabitInput } from "@done/contracts";
import { Elysia, t } from "elysia";
import { engineAvailable, engines, runAgent } from "./agents.ts";
import { browserState, startLoginSession, stopBrowser } from "./browser.ts";
import { checkClassroom, classroomLoginUrl } from "./classroom.ts";
import { config } from "./config.ts";
import { getJob, listJobs } from "./db.ts";
import { recoverInterruptedJobs, startJob } from "./jobs.ts";
import { logHabit, removeLog, safeTimeZone, today } from "./habits.ts";
import { notify, saveSubscription, vapidPublicKey } from "./push.ts";

recoverInterruptedJobs();

const publicDir = join(import.meta.dir, "../public");
const startedAt = Date.now();

function authorized(header: string | null) {
  if (!config.token) return true;
  return header === `Bearer ${config.token}`;
}

const app = new Elysia()
  .use(cors({ origin: config.corsOrigins, allowedHeaders: ["content-type", "authorization", "x-time-zone"] }))
  .onBeforeHandle(({ request, status }) => {
    const path = new URL(request.url).pathname;
    if (path.startsWith("/api/") && request.method !== "OPTIONS" && !authorized(request.headers.get("authorization"))) {
      return status(401, "Missing or wrong access token");
    }
  })
  .get("/health", () => ({
    ok: true,
    startedAt,
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    system: {
      arch: process.arch,
      cpus: cpus().length,
      loadavg: loadavg(),
      memoryTotalMb: Math.round(totalmem() / 1048576),
      memoryFreeMb: Math.round(freemem() / 1048576),
      uptimeSeconds: Math.round(systemUptime()),
    },
    processRssMb: Math.round(process.memoryUsage().rss / 1048576),
    browser: browserState(),
    engines: Object.fromEntries(engines.map((engine) => [engine, engineAvailable(engine)])),
  }))
  .get("/api/habits/today", ({ request }) => today(safeTimeZone(request.headers.get("x-time-zone"))))
  .post("/api/habits/log", ({ body, request, status }) => {
    const parsed = LogHabitInput.safeParse(body);
    if (!parsed.success) return status(400, parsed.error.issues.map((issue) => issue.message).join("; "));
    return logHabit(parsed.data, safeTimeZone(request.headers.get("x-time-zone")));
  })
  .delete("/api/habits/log/:id", ({ params, request }) => removeLog(params.id, safeTimeZone(request.headers.get("x-time-zone"))))
  .get("/api/jobs", () => listJobs())
  .get("/api/jobs/:id", ({ params, status }) => getJob(params.id) ?? status(404, "Not found"))
  .post("/api/classroom/check", () => ({ id: startJob("classroom", "check", checkClassroom) }))
  .post("/api/classroom/login", () => startLoginSession(classroomLoginUrl))
  .post("/api/classroom/login/stop", async () => {
    await stopBrowser();
    return { ok: true };
  })
  .post(
    "/api/agent",
    ({ body }) => ({ id: startJob("agent", `${body.engine}: ${body.prompt}`, (id) => runAgent(id, body.engine, body.prompt)) }),
    {
      body: t.Object({
        engine: t.Union(engines.map((engine) => t.Literal(engine))),
        prompt: t.String({ minLength: 1, maxLength: 20000 }),
      }),
    },
  )
  .get("/api/push/key", () => ({ key: vapidPublicKey }))
  .post("/api/push/subscribe", ({ body }) => {
    saveSubscription(body);
    return { ok: true };
  }, {
    body: t.Object({
      endpoint: t.String(),
      expirationTime: t.Optional(t.Nullable(t.Number())),
      keys: t.Object({ p256dh: t.String(), auth: t.String() }),
    }),
  })
  .post("/api/push/test", async () => ({ sent: await notify("Done.", "Push works from the server") }))
  .get("/shots/:file", ({ params, status }) => {
    const path = join(config.shotsDir, basename(params.file));
    return existsSync(path) ? Bun.file(path) : status(404, "Not found");
  })
  .get("/*", ({ params, status }) => {
    const requested = normalize(params["*"] || "index.html").replace(/^(\.\.[/\\])+/, "");
    const path = join(publicDir, requested);
    if (path.startsWith(publicDir) && existsSync(path) && !path.endsWith("/")) return Bun.file(path);
    return status(404, "Not found");
  })
  .get("/", () => Bun.file(join(publicDir, "index.html")))
  .listen({ hostname: config.host, port: config.port });

console.log(`Done listening on http://${config.host}:${app.server?.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await stopBrowser();
    process.exit(0);
  });
}
