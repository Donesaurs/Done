import { existsSync } from "node:fs";
import { cpus, freemem, loadavg, totalmem, uptime as systemUptime } from "node:os";
import { basename, join, normalize } from "node:path";
import { cors } from "@elysiajs/cors";
import { AskRequest, LogHabitInput } from "@done/contracts";
import { Elysia, t } from "elysia";
import { ask, createEngine, deleteHistory, getHistory, listHistory, setSaved, stats } from "./assistant/index.ts";
import { browserState, startLoginSession, stopBrowser } from "./browser.ts";
import { checkClassroom, classroomLoginUrl } from "./classroom.ts";
import { config } from "./config.ts";
import { getJob, listJobs } from "./db.ts";
import { recoverInterruptedJobs, startJob } from "./jobs.ts";
import { logHabit, removeLog, safeTimeZone, today } from "./habits.ts";
import { notify, saveSubscription, vapidPublicKey } from "./push.ts";

recoverInterruptedJobs();
const engine = createEngine();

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
    askEngine: { name: engine.name, ...engine.status() },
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
  .post("/api/ask", async ({ body, request, status }) => {
    const parsed = AskRequest.safeParse(body);
    if (!parsed.success) return status(400, parsed.error.issues.map((issue) => issue.message).join("; "));
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const event of ask(engine, parsed.data, request.signal)) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          }
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" } });
  })
  .get("/api/ask/history", ({ query }) => listHistory({ q: query.q || undefined, limit: query.limit ? Number(query.limit) : undefined, saved: query.saved === "1" }))
  .get("/api/ask/history/:id", ({ params, status }) => getHistory(params.id) ?? status(404, "Not found"))
  .post("/api/ask/history/:id/saved", ({ params, body, status }) => setSaved(params.id, body.saved) ?? status(404, "Not found"), {
    body: t.Object({ saved: t.Boolean() }),
  })
  .delete("/api/ask/history/:id", ({ params, status }) => (deleteHistory(params.id) ? { ok: true } : status(404, "Not found")))
  .get("/api/ask/stats", ({ request }) => stats(engine, safeTimeZone(request.headers.get("x-time-zone"))))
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
    engine.close();
    await stopBrowser();
    process.exit(0);
  });
}
