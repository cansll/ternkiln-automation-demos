// Calls every tool through the official MCP Inspector CLI: success, empty, error and unexpected input.
// Starts the mock CRM itself. Output: test-output/inspector-cli.txt
// Run: npm run build && node scripts/inspector-check.mjs
import { spawn, spawnSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { createServer } from "node:net";

const INSPECTOR = "@modelcontextprotocol/inspector@2.17.0";
const root = new URL("..", import.meta.url).pathname;
// The mock runs in its own process: spawnSync below blocks this process's event loop.
const port = await new Promise((r) => { const s = createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => r(p)); }); });
const mock = spawn(process.execPath, ["build/mock-crm.js", String(port)], { cwd: root, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));
const env = { ...process.env, CRM_BASE_URL: `http://127.0.0.1:${port}`, NO_PROXY: "127.0.0.1,localhost" };

// [tool, case, args, expectation]  expectation: "ok" | "empty" | "error" | "rejected"
const cases = [
  ["list_records", "success", { stage: "won", limit: 3 }, "ok"],
  ["list_records", "empty", { offset: 500 }, "empty"],
  ["list_records", "error (limit out of range)", { limit: 500 }, "rejected"],
  ["list_records", "unexpected input (injection string as stage)", { stage: "'; DROP TABLE records; --" }, "rejected"],
  ["search_records", "success", { query: "harbor" }, "ok"],
  ["search_records", "empty", { query: "zzz-no-such-company" }, "empty"],
  ["search_records", "error (query too short)", { query: "a" }, "rejected"],
  ["search_records", "unexpected input (number instead of text)", { query: 12345 }, "rejected"],
  ["get_record", "success", { id: "C-1001" }, "ok"],
  ["get_record", "error (unknown id)", { id: "C-9999" }, "error"],
  ["get_record", "unexpected input (path traversal)", { id: "../../etc/passwd" }, "rejected"],
  ["get_record", "empty input (no id)", {}, "rejected"],
  ["add_note", "success", { id: "C-1002", text: "Sent the proposal draft.", author: "Inspector" }, "ok"],
  ["add_note", "error (unknown id)", { id: "C-9999", text: "Hello" }, "error"],
  ["add_note", "empty input (blank text)", { id: "C-1002", text: "   " }, "rejected"],
  ["add_note", "unexpected input (501 characters)", { id: "C-1002", text: "x".repeat(501) }, "rejected"],
];

function inspector(args) {
  // The Inspector passes only a minimal environment to the server, so the API URL goes in with -e.
  const r = spawnSync("npx", ["-y", INSPECTOR, "--cli", "-e", `CRM_BASE_URL=${env.CRM_BASE_URL}`, "node", "build/server.js", ...args], { cwd: root, env, encoding: "utf8", timeout: 120000 });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}

const lines = [`# MCP Inspector CLI (${INSPECTOR}) against the local mock CRM, ${new Date().toISOString()}`];
let failures = 0;
const list = inspector(["--method", "tools/list"]);
const names = [...list.out.matchAll(/"name": "([a-z_]+)"/g)].map((m) => m[1]).filter((n) => !["object"].includes(n));
lines.push(`tools/list -> ${names.join(", ")}`);

for (const [tool, label, args, expect] of cases) {
  const argv = ["--method", "tools/call", "--tool-name", tool];
  for (const [k, v] of Object.entries(args)) argv.push("--tool-arg", `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`);
  const { code, out } = inspector(argv);
  let got;
  if (/"isError": true/.test(out)) got = /validation|invalid/i.test(out) ? "rejected" : /was not found/.test(out) ? "error" : "other error";
  else if (code !== 0 || /MCP error|McpError|-32602/i.test(out)) got = "rejected";
  else if (/No records (found|match)/.test(out)) got = "empty";
  else got = "ok";
  const pass = got === expect;
  if (!pass) failures++;
  const msg = (out.match(/"text": "((?:[^"\\]|\\.){0,160})/)?.[1] ?? out.split("\n").find((l) => /error/i.test(l)) ?? "").replace(/\\n.*/, "");
  lines.push(`${pass ? "PASS" : "FAIL"} ${tool} | ${label} | expected ${expect}, got ${got} | ${msg.trim()}`);
}
lines.push(failures ? `${failures} FAILED` : `ALL PASS (${cases.length} calls)`);
mock.kill();
mkdirSync(`${root}test-output`, { recursive: true });
writeFileSync(`${root}test-output/inspector-cli.txt`, lines.join("\n") + "\n");
console.log(lines.join("\n"));
process.exit(failures ? 1 : 0);
