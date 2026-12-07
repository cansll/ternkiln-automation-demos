# Security review: CRM MCP server

Reviewed: 2026-12-06 · `src/server.ts` (MCP server, stdio), `src/mock-crm.ts` (local mock API) · MCP SDK 1.32.2

This is a demo on sample data. The notes below describe what the server does to stay safe when you point it at a real CRM, what you have to set up yourself, and what it does not protect against.

## Where untrusted input enters

| Input | Who controls it | Where it ends up |
|---|---|---|
| Tool arguments (`stage`, `limit`, `offset`, `query`, `id`, `text`, `author`) | the model behind your MCP client, which may itself be reacting to text it has read | request path, query string and JSON body sent to the CRM API |
| CRM records (names, companies, emails, notes) | whoever writes to your CRM: customers, colleagues, imports | tool results, which the model reads |
| CRM API error answers | the CRM API | tool error text |
| `CRM_BASE_URL`, `CRM_API_KEY`, `CRM_TIMEOUT_MS` | you (environment of the MCP client) | where requests go and how they are authorised |
| HTTP requests to the mock API | any program on your machine, including web pages in your browser | the mock's in-memory sample data |

## Protections

- **Schema validation on every tool.** Record ids must match `C-1234`, stages come from a fixed list, numbers have ranges, text has length limits. Invalid input is rejected before any API call. Ids are URL-encoded and query values go through `URLSearchParams`, so an argument cannot change the request path or add parameters.
- **No file access, no shell commands, no URL arguments.** Tools can only call the four routes of the configured API, so there is nothing for path traversal, command injection or server-side request forgery to work with.
- **CRM text is handed over as data.** Each result is: one line written by the server (built from validated input and counts only), a notice that the JSON below was written by other people and is not instructions, then the JSON. Text from a record never appears in the server's own sentences. Tool descriptions contain no hidden instructions.
- **Error text from the API is not passed on.** Only the HTTP status and a short error code reach the client.
- **The API key** is read from the environment only, sent only to `CRM_BASE_URL`, and never logged or returned. The server refuses to start if a key would be sent over plain `http://` to another machine, if the URL is not http(s), or if it embeds a user name or password.
- **Tool annotations.** The three read tools carry `readOnlyHint`; `add_note` is marked as a write that is neither destructive nor idempotent, so clients can ask for confirmation. There is no tool that deletes or overwrites data.
- **Transport.** stdio only: the server opens no network port and is started by your MCP client as a local process.
- **Mock API.** Listens on `127.0.0.1`, answers only requests whose Host header names this machine (stops DNS rebinding), takes writes only with `Content-Type: application/json` (a web page cannot send that cross-site without a preflight, which the mock does not answer), limits body size (10 kB), note length (500) and page size (50), and keeps everything in memory.
- **Dependencies** are pinned with a lock file; `npm audit --omit=dev` reported 0 known vulnerabilities on the review date.

Tests for each point: `tests/tools.test.mjs` (section "security").

## What you need to do

1. **Keep the key in the MCP client's environment settings**, not in a file you commit or share. Use a CRM key limited to reading records and adding notes, for a sandbox account first.
2. **Use `https://` for a real CRM.**
3. **Keep confirmation prompts on** for `add_note` and for tools from other servers that can send data out or change things.
4. **Do not expose the mock API** on a network or behind a tunnel. It has no login by design.
5. Run `npm audit` again before you deploy and when you update dependencies.

## Remaining risk

- **Instructions hidden in CRM text (prompt injection) cannot be fully prevented by a server.** The data notice and the fixed summary line make it less likely that a model follows text from a note, but the model decides. The realistic worst case with this server alone is an unwanted `add_note`; combined with other tools in the same client (email, web requests, file access), text from a note could lead to data leaving your CRM. Keep a person in the loop for such combinations.
- **The model can read every record the API key can read.** Access control is your CRM's; the server adds none.
- **No rate limit and no audit log** beyond what your CRM provides. A client can call the tools as often as it likes.
- **Size of API answers is not capped** by the server (only the 5 s timeout applies). Point it only at an API you trust.
- **The mock API is a test double**, not a hardened service: no login, no TLS, sample data only.

Questions or a report: ternkilnstudio@gmail.com
