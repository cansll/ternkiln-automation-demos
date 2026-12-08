// Shared helpers for tests/n8n-e2e.mjs and tests/n8n-e2e-live.mjs: a throwaway local n8n, its CLI, credentials
// imported into its temporary database, workflow copies for each scenario, and a small CSV reader.
// n8n is started through `npx -y -p node@24 -p n8n@2.49.9 n8n`; set N8N_CMD to use an installed n8n instead.
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";

const pexec = promisify(execFile);
export const root = new URL("..", import.meta.url).pathname;
export const CMD = (process.env.N8N_CMD ?? "npx -y -p node@24 -p n8n@2.49.9 n8n").split(" ");

// A throwaway n8n home in `run`. Requests to 127.0.0.1 never go through a proxy.
export function n8nEnv(run, port) {
  return {
    ...process.env,
    N8N_USER_FOLDER: `${run}/n8n`,
    N8N_RESTRICT_FILE_ACCESS_TO: `${run}/output`,
    N8N_DIAGNOSTICS_ENABLED: "false",
    N8N_PERSONALIZATION_ENABLED: "false",
    N8N_VERSION_NOTIFICATIONS_ENABLED: "false",
    N8N_TEMPLATES_ENABLED: "false",
    N8N_PORT: String(port),
    N8N_RUNNERS_BROKER_PORT: String(port + 1),
    N8N_SECURE_COOKIE: "false",
    N8N_LISTEN_ADDRESS: "127.0.0.1",
    GENERIC_TIMEZONE: "UTC",
    NO_PROXY: "127.0.0.1,localhost",
    no_proxy: "127.0.0.1,localhost",
  };
}

export function freshRun(run) {
  rmSync(run, { recursive: true, force: true });
  mkdirSync(`${run}/output`, { recursive: true });
  mkdirSync(`${run}/n8n`, { recursive: true });
}

// Async on purpose: the local stand-in servers run in the test process and must keep answering while n8n runs.
export async function n8n(env, args) {
  const { stdout } = await pexec(CMD[0], [...CMD.slice(1), ...args], { env, maxBuffer: 1 << 28, timeout: 600000 });
  return stdout;
}
export async function n8nFails(env, args) {
  try {
    await n8n(env, args);
    return "";
  } catch (e) {
    return `${e.stdout ?? ""}\n${e.stderr ?? ""}`;
  }
}

export function startServer(env) {
  const server = spawn(CMD[0], [...CMD.slice(1), "start"], { env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  server.stdout.on("data", (d) => (log += d));
  server.stderr.on("data", (d) => (log += d));
  return { server, log: () => log };
}
export async function stopServer(server) {
  // npx starts n8n as a child process: stop the whole process group.
  try { process.kill(-server.pid, "SIGTERM"); } catch {}
  await new Promise((r) => setTimeout(r, 3000));
  try { process.kill(-server.pid, "SIGKILL"); } catch {}
}

// Credentials live only in the temporary n8n database of the run, never in the workflow file.
export async function importCredentials(env, run, list) {
  const file = `${run}/credentials.json`;
  writeFileSync(file, JSON.stringify(list), { mode: 0o600 });
  try { await n8n(env, ["import:credentials", `--input=${file}`]); } finally { rmSync(file, { force: true }); }
}

// Copies the shipped workflow with a new id. settings: values for the Settings node. creds: credential refs per
// credential type, set on every node that uses that type (what picking the credential in the editor does).
// edit(wf, byName) adapts the copy for one scenario.
export async function importWorkflow(env, run, id, { settings = {}, creds = {}, edit = () => {} } = {}) {
  const wf = JSON.parse(readFileSync(`${root}workflow/support-ticket-triage.json`, "utf8"));
  wf.id = id;
  const byName = Object.fromEntries(wf.nodes.map((n) => [n.name, n]));
  const fields = byName.Settings.parameters.assignments.assignments;
  for (const [k, v] of Object.entries(settings)) {
    const f = fields.find((a) => a.name === k);
    if (!f) throw new Error(`no setting ${k}`);
    f.value = v;
  }
  const uses = {
    httpHeaderAuthWebhook: ["Webhook: new ticket"],
    httpHeaderAuthCrm: ["CRM: get customers", "lookup_customer"],
    openAiApi: ["Chat model (OpenAI-compatible)"],
  };
  for (const [kind, ref] of Object.entries(creds)) {
    for (const name of uses[kind]) byName[name].credentials = { [kind.startsWith("httpHeaderAuth") ? "httpHeaderAuth" : kind]: ref };
  }
  edit(wf, byName);
  const path = `${run}/${id}.json`;
  writeFileSync(path, JSON.stringify(wf));
  await n8n(env, ["import:workflow", `--input=${path}`]);
  return wf;
}

// Small CSV reader (quoted fields, doubled quotes). Returns one object per row.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  const [cols, ...data] = rows;
  return data.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i] ?? ""])));
}
export const readCsv = (path) => parseCsv(readFileSync(path, "utf8"));
export const fileFor = (dir, prefix) => readdirSync(dir).find((f) => f.startsWith(prefix));
export const rowsOf = (dir, prefix) => readdirSync(dir).filter((f) => f.startsWith(prefix)).flatMap((f) => readCsv(`${dir}/${f}`));
export const readJsonl = (path) => {
  try { return readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
};
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
