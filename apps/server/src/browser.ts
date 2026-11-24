import { chromium, type Page } from "playwright";
import { config } from "./config.ts";

type Session = { proc: Bun.Subprocess; mode: "check" | "login"; stopTimer?: Timer };

let session: Session | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function chromeVersion(executable: string) {
  const proc = Bun.spawn([executable, "--version"], { stdout: "pipe", stderr: "ignore" });
  const text = await new Response(proc.stdout).text();
  return text.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1] ?? "140.0.0.0";
}

function platformToken() {
  return process.arch === "arm64" ? "X11; Linux aarch64" : "X11; Linux x86_64";
}

async function waitForDebugger(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${config.debugPort}/json/version`);
      if (res.ok) return;
    } catch {}
    await Bun.sleep(250);
  }
  throw new Error("Browser did not start in time");
}

async function launch(mode: Session["mode"]) {
  if (session) {
    if (mode === "login") session.mode = "login";
    return session;
  }
  const executable = chromium.executablePath();
  const version = await chromeVersion(executable);
  const userAgent = `Mozilla/5.0 (${platformToken()}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
  const proc = Bun.spawn(
    [
      executable,
      "--headless=new",
      `--user-data-dir=${config.profileDir}`,
      `--remote-debugging-port=${config.debugPort}`,
      "--remote-debugging-address=127.0.0.1",
      `--user-agent=${userAgent}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-dev-shm-usage",
      "--window-size=1366,900",
      "about:blank",
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  session = { proc, mode };
  proc.exited.then(() => {
    if (session?.proc === proc) session = null;
  });
  await waitForDebugger();
  return session;
}

export function browserState() {
  return session ? { running: true, mode: session.mode } : { running: false as const };
}

export async function stopBrowser() {
  const current = session;
  if (!current) return;
  clearTimeout(current.stopTimer);
  session = null;
  current.proc.kill();
  await current.proc.exited;
}

export async function withPage<T>(work: (page: Page) => Promise<T>): Promise<T> {
  const run = async () => {
    const startedHere = !session;
    await launch("check");
    const browser = await chromium.connectOverCDP(`http://127.0.0.1:${config.debugPort}`);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = await context.newPage();
    try {
      return await work(page);
    } finally {
      await page.close().catch(() => {});
      await browser.close().catch(() => {});
      if (startedHere && session?.mode === "check") await stopBrowser();
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

export async function startLoginSession(url: string, minutes = 15) {
  const current = await launch("login");
  clearTimeout(current.stopTimer);
  current.stopTimer = setTimeout(() => void stopBrowser(), minutes * 60 * 1000);
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${config.debugPort}`);
  const context = browser.contexts()[0] ?? (await browser.newContext());
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded" }).catch(() => {});
  await browser.close().catch(() => {});
  return { debugPort: config.debugPort, expiresAt: Date.now() + minutes * 60 * 1000 };
}
