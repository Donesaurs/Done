const $ = (selector) => document.querySelector(selector);
const labels = { classroom: "Classroom check", agent: "Agent run" };
const open = new Set();
let engine = "codex";
let pollTimer;

function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(el.timer);
  el.timer = setTimeout(() => el.classList.remove("show"), 2600);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: options.body ? { "content-type": "application/json" } : undefined,
  });
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

function escape(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function relative(ms) {
  const seconds = Math.round((Date.now() - ms) / 1000);
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)}h`;
  return `${Math.round(seconds / 86400)}d`;
}

function renderOutput(job) {
  if (!job.output && !job.error) return job.status === "running" ? '<p class="hint">Working…</p>' : "";
  let html = "";
  if (job.kind === "classroom" && job.output) {
    try {
      const data = JSON.parse(job.output);
      if (job.status === "login_required") html += '<p class="hint">Signed out. Use “Open sign-in”, then check again.</p>';
      if (data.classes) html += `<pre>${escape(data.classes.join("\n"))}</pre>`;
      if (data.todo) html += `<pre>${escape(data.todo.join("\n"))}</pre>`;
      for (const shot of data.shots ?? []) html += `<a href="/shots/${encodeURIComponent(shot)}" target="_blank"><img loading="lazy" src="/shots/${encodeURIComponent(shot)}" alt="" /></a>`;
    } catch {
      html += `<pre>${escape(job.output)}</pre>`;
    }
  } else if (job.output) {
    html += `<pre>${escape(job.output)}</pre>`;
  }
  if (job.error) html += `<pre class="error">${escape(job.error)}</pre>`;
  return html;
}

function renderJobs(jobs) {
  const list = $("#jobs");
  if (!jobs.length) {
    list.innerHTML = '<p class="hint">Nothing yet.</p>';
    return;
  }
  list.innerHTML = jobs
    .map((job) => {
      const title = job.kind === "agent" ? job.input : labels[job.kind] ?? job.kind;
      return `<li id="job-${job.id}"><details ${open.has(job.id) ? "open" : ""} data-id="${job.id}">
        <summary><span class="status ${job.status}"></span><span class="title">${escape(title)}</span><time>${relative(job.created_at)}</time></summary>
        <div class="body">${renderOutput(job)}</div>
      </details></li>`;
    })
    .join("");
  list.querySelectorAll("details").forEach((el) =>
    el.addEventListener("toggle", () => (el.open ? open.add(el.dataset.id) : open.delete(el.dataset.id))),
  );
}

async function refreshJobs() {
  try {
    const jobs = await api("/api/jobs");
    renderJobs(jobs);
    clearTimeout(pollTimer);
    pollTimer = setTimeout(refreshJobs, jobs.some((job) => job.status === "running") ? 2500 : 15000);
  } catch {
    pollTimer = setTimeout(refreshJobs, 5000);
  }
}

async function refreshHealth() {
  const pill = $("#health-pill");
  try {
    const h = await api("/health");
    pill.textContent = "online";
    pill.className = "pill ok";
    const stats = [
      ["Memory free", `${h.system.memoryFreeMb} / ${h.system.memoryTotalMb} MB`],
      ["Load", h.system.loadavg.map((n) => n.toFixed(2)).join(" ")],
      ["CPU", `${h.system.cpus} × ${h.system.arch}`],
      ["Server RSS", `${h.processRssMb} MB`],
      ["Browser", h.browser.running ? h.browser.mode : "idle"],
      ["Engines", Object.entries(h.engines).map(([k, v]) => `${k} ${v ? "✓" : "✗"}`).join("  ")],
    ];
    $("#stats").innerHTML = stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${escape(v)}</dd></div>`).join("");
  } catch {
    pill.textContent = "offline";
    pill.className = "pill bad";
  }
}

async function withButton(button, work) {
  button.disabled = true;
  try {
    await work();
  } catch (error) {
    toast(error.message.slice(0, 120));
  } finally {
    button.disabled = false;
  }
}

$("#classroom-check").addEventListener("click", (e) =>
  withButton(e.currentTarget, async () => {
    const { id } = await api("/api/classroom/check", { method: "POST" });
    open.add(id);
    toast("Checking Classroom");
    refreshJobs();
  }),
);

$("#classroom-login").addEventListener("click", (e) =>
  withButton(e.currentTarget, async () => {
    const info = await api("/api/classroom/login", { method: "POST" });
    const el = $("#login-info");
    el.textContent = `Sign-in browser open until ${new Date(info.expiresAt).toLocaleTimeString()}. From the Mac: tunnel port ${info.debugPort} over SSH, then open chrome://inspect.`;
    el.classList.remove("hidden");
    refreshHealth();
  }),
);

$("#engine").addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  engine = button.dataset.engine;
  $("#engine").querySelectorAll("button").forEach((b) => b.classList.toggle("active", b === button));
});

$("#agent-run").addEventListener("click", (e) =>
  withButton(e.currentTarget, async () => {
    const prompt = $("#prompt").value.trim();
    if (!prompt) return toast("Write a prompt first");
    const { id } = await api("/api/agent", { method: "POST", body: JSON.stringify({ engine, prompt }) });
    open.add(id);
    $("#prompt").value = "";
    toast("Running in background");
    refreshJobs();
  }),
);

function urlBase64ToUint8Array(base64) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function pushStatus() {
  const info = $("#push-info");
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
    info.textContent = "Push isn't supported here. On iPhone, add Done. to the Home Screen first.";
    return;
  }
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription();
  info.textContent = sub ? "This device receives notifications." : "Not enabled on this device.";
}

$("#push-enable").addEventListener("click", (e) =>
  withButton(e.currentTarget, async () => {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("Notification permission denied");
    const reg = await navigator.serviceWorker.ready;
    const { key } = await api("/api/push/key");
    const sub =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
    await api("/api/push/subscribe", { method: "POST", body: JSON.stringify(sub) });
    toast("Notifications enabled");
    pushStatus();
  }),
);

$("#push-test").addEventListener("click", (e) =>
  withButton(e.currentTarget, async () => {
    const { sent } = await api("/api/push/test", { method: "POST" });
    toast(sent ? `Sent to ${sent} device${sent > 1 ? "s" : ""}` : "No devices enabled yet");
  }),
);

if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").then(pushStatus);

refreshHealth();
refreshJobs();
setInterval(refreshHealth, 10000);
