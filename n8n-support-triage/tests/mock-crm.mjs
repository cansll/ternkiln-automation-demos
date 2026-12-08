// Local stand-in for a CRM-style REST API (no account, no internet). Used by the tests, and by you to try the
// CRM steps before connecting your own CRM.
//   GET /v1/customers?email=<address>&page=<n>  ->  { data: [{id, email, plan, account_status}], page, next_page }
// Needs the header X-Api-Key: <key>. Two pages of two records each for an address with several records, to show
// pagination. Test addresses: one starting with "retry." answers 429 (Retry-After: 1) the first time it is asked,
// one starting with "crmdown." always answers 503.
// Run: node tests/mock-crm.mjs [port] [api-key]      (defaults 3010, demo-crm-key)
import { createServer } from "node:http";
import { appendFileSync } from "node:fs";

const RECORDS = [
  { id: "C-1001", email: "ava.sample@example.com", plan: "pro", account_status: "active" },
  { id: "C-1002", email: "ben.demo@example.com", plan: "team", account_status: "active" },
  { id: "C-1004", email: "dan.placeholder@example.com", plan: "starter", account_status: "active" },
  { id: "C-1006", email: "finn.mock@example.net", plan: "agency", account_status: "trial" },
  { id: "C-1007", email: "gia.sample@example.com", plan: "enterprise", account_status: "active" },
  { id: "C-1017", email: "gia.sample@example.com", plan: "enterprise", account_status: "active" },
  { id: "C-1027", email: "gia.sample@example.com", plan: "pro", account_status: "suspended" },
  { id: "C-1009", email: "ivy.demo@example.org", plan: "pro", account_status: "past_due" },
  { id: "C-1012", email: "lea.sample@example.com", plan: "starter", account_status: "active" },
  { id: "C-2001", email: "retry.sample@example.com", plan: "pro", account_status: "active" },
  { id: "C-9999", email: "someone.else@example.com", plan: "enterprise", account_status: "active" },
];
const PAGE_SIZE = 2;

export function startMockCrm({ port = 0, apiKey = "demo-crm-key", logFile } = {}) {
  const asked = new Map();
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const keyOk = req.headers["x-api-key"] === apiKey;
    const email = (url.searchParams.get("email") ?? "").toLowerCase();
    const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
    const send = (code, body, headers = {}) => {
      if (logFile) appendFileSync(logFile, JSON.stringify({ path: url.pathname, email, page, key_ok: keyOk, code }) + "\n");
      res.writeHead(code, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(body));
    };
    if (req.method !== "GET" || url.pathname !== "/v1/customers") return send(404, { error: "not found" });
    if (!keyOk) return send(401, { error: "invalid api key" });
    if (email.startsWith("crmdown.")) return send(503, { error: "service unavailable" });
    if (email.startsWith("retry.")) {
      const n = (asked.get(email) ?? 0) + 1;
      asked.set(email, n);
      if (n === 1) return send(429, { error: "rate limited" }, { "retry-after": "1" });
    }
    const all = email ? RECORDS.filter((r) => r.email === email) : RECORDS;
    const data = all.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    send(200, { data, page, next_page: page * PAGE_SIZE < all.length ? page + 1 : null });
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port })));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { port } = await startMockCrm({ port: Number(process.argv[2] ?? 3010), apiKey: process.argv[3] ?? "demo-crm-key" });
  console.log(`mock CRM on http://127.0.0.1:${port}/v1  (header X-Api-Key: ${process.argv[3] ?? "demo-crm-key"})`);
}
