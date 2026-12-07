// Local mock CRM API with SAMPLE DATA only. No network access beyond 127.0.0.1,
// no persistence: notes added through the API live in memory until the process stops.
//
// It has no login, so it protects itself the way a local-only service should: it listens on
// 127.0.0.1, answers only requests addressed to this machine (Host header), and takes writes
// only as application/json. A web page open in a browser on the same machine can therefore
// neither read the data nor add notes through it.
import { createServer, IncomingMessage, Server, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export interface Note { at: string; author: string; text: string }
export interface CrmRecord {
  id: string; name: string; email: string; company: string; stage: string;
  deal_value_usd: number; owner: string; created: string; notes: Note[];
}

const here = dirname(fileURLToPath(import.meta.url));
const DATA_FILE = join(here, "..", "data", "crm-sample.json");

export function loadSample(): { stages: string[]; records: CrmRecord[] } {
  const raw = JSON.parse(readFileSync(DATA_FILE, "utf8"));
  return { stages: raw.stages, records: raw.records };
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json", "x-content-type-options": "nosniff", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

const MAX_BODY_BYTES = 10_000;
const MAX_NOTE_LENGTH = 500;
const MAX_AUTHOR_LENGTH = 60;
const MAX_PAGE_SIZE = 50;

class HttpError extends Error {
  constructor(public status: number, code: string) { super(code); }
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += c.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large");
    chunks.push(c as Buffer);
  }
  try {
    return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

// "application/json" with optional parameters such as "; charset=utf-8".
function isJson(req: IncomingMessage): boolean {
  return /^application\/json\s*(;.*)?$/i.test(String(req.headers["content-type"] ?? "").trim());
}

// True when the request was addressed to this machine by name or loopback address.
function isLocalHost(req: IncomingMessage): boolean {
  const host = String(req.headers.host ?? "").toLowerCase().replace(/:\d+$/, "");
  return host === "127.0.0.1" || host === "localhost" || host === "[::1]";
}

// Whole number from a query parameter, kept inside [min, max]; anything else gives the fallback.
function intParam(value: string | null, fallback: number, min: number, max: number): number {
  const n = Number(value ?? fallback);
  return Number.isInteger(n) ? Math.min(max, Math.max(min, n)) : fallback;
}

export function createMockCrm(): Server {
  const { stages, records } = loadSample();
  return createServer(async (req, res) => {
    try {
      if (!isLocalHost(req)) return send(res, 403, { error: "forbidden_host" });
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      const parts = url.pathname.split("/").filter(Boolean);
      if (req.method === "GET" && url.pathname === "/health") return send(res, 200, { ok: true, sample_data: true });
      if (req.method === "GET" && url.pathname === "/stages") return send(res, 200, { stages });
      if (req.method === "GET" && url.pathname === "/records") {
        const stage = url.searchParams.get("stage");
        const q = (url.searchParams.get("q") ?? "").toLowerCase();
        const limit = intParam(url.searchParams.get("limit"), 10, 1, MAX_PAGE_SIZE);
        const offset = intParam(url.searchParams.get("offset"), 0, 0, 10_000);
        let rows = records;
        if (stage) rows = rows.filter((r) => r.stage === stage);
        if (q) rows = rows.filter((r) => [r.name, r.company, r.email].some((v) => v.toLowerCase().includes(q)));
        const page = rows.slice(offset, offset + limit).map(({ notes, ...rest }) => ({ ...rest, note_count: notes.length }));
        return send(res, 200, { total: rows.length, offset, limit, records: page });
      }
      if (parts[0] === "records" && parts.length === 2 && req.method === "GET") {
        const rec = records.find((r) => r.id === parts[1]);
        return rec ? send(res, 200, rec) : send(res, 404, { error: "not_found", id: parts[1] });
      }
      if (parts[0] === "records" && parts[2] === "notes" && parts.length === 3 && req.method === "POST") {
        const rec = records.find((r) => r.id === parts[1]);
        if (!isJson(req)) return send(res, 415, { error: "content_type_must_be_application_json" });
        if (!rec) return send(res, 404, { error: "not_found", id: parts[1] });
        const body = await readJson(req);
        if (body === null || typeof body !== "object" || Array.isArray(body)) return send(res, 400, { error: "json_object_required" });
        const { text, author = "MCP demo" } = body as { text?: unknown; author?: unknown };
        if (typeof text !== "string" || !text.trim()) return send(res, 400, { error: "text_required" });
        if (text.trim().length > MAX_NOTE_LENGTH) return send(res, 400, { error: "text_too_long" });
        if (typeof author !== "string" || !author.trim() || author.trim().length > MAX_AUTHOR_LENGTH) return send(res, 400, { error: "invalid_author" });
        const note: Note = { at: new Date().toISOString(), author: author.trim(), text: text.trim() };
        rec.notes.push(note);
        return send(res, 201, { id: rec.id, note, note_count: rec.notes.length });
      }
      return send(res, 404, { error: "unknown_route" });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.status, { error: e.message });
      return send(res, 400, { error: "bad_request" });
    }
  });
}

// `node build/mock-crm.js [port]` starts the mock on 127.0.0.1.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(process.argv[2] ?? process.env.MOCK_CRM_PORT ?? 4010);
  createMockCrm().listen(port, "127.0.0.1", () => {
    console.log(`Mock CRM (sample data) listening on http://127.0.0.1:${port}`);
  });
}
