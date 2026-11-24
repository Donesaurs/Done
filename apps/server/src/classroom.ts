import { join } from "node:path";
import type { Page } from "playwright";
import { withPage } from "./browser.ts";
import { config } from "./config.ts";
import type { JobResult } from "./jobs.ts";

const base = "https://classroom.google.com/u/0";

export const classroomLoginUrl = `https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(`${base}/h`)}`;

function isSignedOut(page: Page) {
  const host = new URL(page.url()).hostname;
  return host !== "classroom.google.com";
}

async function capture(page: Page, id: string, name: string) {
  const file = `${id}-${name}.png`;
  await page.screenshot({ path: join(config.shotsDir, file), fullPage: false }).catch(() => {});
  return file;
}

function lines(text: string) {
  return [...new Set(text.split("\n").map((line) => line.trim()).filter(Boolean))].slice(0, 200);
}

async function read(page: Page, url: string) {
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}

export async function checkClassroom(id: string): Promise<JobResult> {
  return withPage(async (page) => {
    await read(page, `${base}/h`);
    if (isSignedOut(page)) {
      const shot = await capture(page, id, "signin");
      return { status: "login_required", output: JSON.stringify({ url: page.url(), shots: [shot] }) };
    }
    const classes = lines(await page.locator("main, body").first().innerText());
    const homeShot = await capture(page, id, "home");
    await read(page, `${base}/a/not-turned-in/all`);
    if (isSignedOut(page)) return { status: "login_required", output: JSON.stringify({ url: page.url(), shots: [homeShot] }) };
    const todo = lines(await page.locator("main, body").first().innerText());
    const todoShot = await capture(page, id, "todo");
    return { status: "done", output: JSON.stringify({ classes, todo, shots: [homeShot, todoShot] }) };
  });
}
