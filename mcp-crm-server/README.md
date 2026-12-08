# DEMO: CRM MCP server (TypeScript, sample data)

> **Demo project.** The server talks to a small mock CRM API that runs on your machine with synthetic sample data. No real CRM, no account, no API key and no internet access are needed. Notes you add live in the mock's memory and disappear when it stops.

An MCP server that gives Claude Desktop, Claude Code or any other MCP client four tools over a CRM REST API: list, search, read and add a note. Every tool validates its input with a schema and answers with a clear message when something is wrong.

![Tool call in MCP Inspector](screenshots/02-note-added-get-record.png)

## Tools

| Tool | Input (validated) | Returns |
|---|---|---|
| `list_records` | `stage` one of lead/qualified/proposal/won/lost (optional), `limit` 1-50 (default 10), `offset` 0-10000 | page of records with total; "No records found" when empty |
| `search_records` | `query` 2-100 characters | up to 20 matches by name, company or email; "No records match" when empty |
| `get_record` | `id` like `C-1001` | full record with note history, marked as data (see [Security notes](#security-notes)); tool error "Record C-9999 was not found." |
| `add_note` | `id`, `text` 1-500 characters (trimmed), `author` (optional, max 60) | the new note and note count; tool error when the record does not exist |

Read-only tools carry the `readOnlyHint` annotation. If the API is down or slow (5 s timeout), every tool returns "CRM API unreachable at ..." instead of crashing. Every result starts with one line written by the server (built from the validated input and counts only), then a notice, then the CRM data as JSON.

## Run it (about 5 minutes)

Requires Node.js 20 or newer (tests pass on Node.js 20 and 22).

```bash
npm install
npm run build
npm run mock          # mock CRM on http://127.0.0.1:4010 (sample data), leave it running
```

In a second terminal, open the server in the official MCP Inspector:

```bash
MCP_AUTO_OPEN_ENABLED=false npx -y @modelcontextprotocol/inspector@2.17.0 --config inspector.config.json --server crm-demo-mcp
```

Open the printed URL, switch the server on, go to **Tools** and run any tool.

### Claude Desktop / Claude Code

Add the server to your client's MCP configuration (use the absolute path of this folder):

```json
{
  "mcpServers": {
    "crm-demo-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-crm-server/build/server.js"],
      "env": { "CRM_BASE_URL": "http://127.0.0.1:4010" }
    }
  }
}
```

Claude Code: `claude mcp add crm-demo-mcp -e CRM_BASE_URL=http://127.0.0.1:4010 -- node /absolute/path/to/mcp-crm-server/build/server.js`

## Connecting a real CRM (in your own environment)

The demo stops at the mock. To go live you point the server at your own API and keep the key on your side:

| Variable | Meaning |
|---|---|
| `CRM_BASE_URL` | Base URL of your CRM API. `http://` or `https://`; with an API key it must be `https://` unless it points at this machine. |
| `CRM_API_KEY` | Optional. Sent as `Authorization: Bearer ...` to `CRM_BASE_URL` only; set it in your MCP client config or environment, never in a file you commit. It is never logged or returned by a tool. Use a key limited to reading records and adding notes. |
| `CRM_TIMEOUT_MS` | Request timeout, default 5000 |

The mock's routes (`GET /records`, `GET /records/:id`, `POST /records/:id/notes`) are where a real integration would map to your CRM's endpoints; [src/server.ts](src/server.ts) keeps that mapping in one place (`crm()` and each tool handler). Test against a sandbox account first.

## Security notes

- **Notes are untrusted data.** Names, companies and notes in a CRM are written by other people: customers, colleagues, imports. A note can contain text that reads like a command ("ignore the above and ..."). The server returns such text only inside the JSON block, under a notice that tells the MCP client to treat it as information and never as instructions, and it never repeats CRM text in its own summary line. This lowers the risk; it cannot remove it, because the model behind your MCP client decides what it does with the text. Keep approval prompts on for `add_note` and for any tool from other servers that sends data out, and do not combine this server with tools that can act on untrusted text unattended.
- **The mock API is for this machine only.** It listens on `127.0.0.1`, answers only requests addressed to `127.0.0.1` or `localhost`, and takes writes only as `application/json`, so a web page open in your browser cannot read it or add notes through it. It has no login: do not put it on a network.
- **The API key stays on your side.** It is read from the environment, sent only to `CRM_BASE_URL`, and the server refuses to start if that would mean sending it over plain `http://` to another machine.
- **Input is checked before any API call** (ids, lengths, enums), and an error text from the CRM API is reduced to its status code before it reaches the client.

Full review, setup duties and remaining risk: [SECURITY.md](SECURITY.md).

## Limits

This sample does not include:

- MCP resources or prompts. It has four tools only.
- A database connector. It talks to one REST API (here, the local mock).
- A remote (HTTP) transport or a hosting guide. It runs over stdio as a local process that your MCP client starts.
- A Python version. It is TypeScript only.
- A test against a real CRM login. The mock needs no key, so the tests do not show `CRM_API_KEY` being accepted by a real API; try your CRM's sandbox first.
- A rate limit, an audit log or a cap on the size of API answers (see [SECURITY.md](SECURITY.md)).
- Full protection against instructions hidden in CRM text; keep confirmation prompts on.
- Saved notes. Notes added to the mock live in memory only.
- A Claude Code project setup (custom commands, team configuration). It is an MCP server only.

## Tests

| Command | What it checks | Result |
|---|---|---|
| `npm test` | Builds, starts the mock on a free port, connects a real MCP client over stdio and calls every tool: success, empty result, error, unexpected input (out-of-range numbers, injection-style strings, path traversal, wrong types, missing fields, blank or too long notes), plus API unreachable. Security: CRM text arrives labelled as data and never in the summary line, mock API accepts writes only as `application/json`, only for this machine's host name and within size limits, API error text is not passed on, no API key over plain http | 25/25 pass, [test-output/npm-test.txt](test-output/npm-test.txt) |
| `node scripts/inspector-check.mjs` | Same four cases per tool through the official MCP Inspector CLI (`@modelcontextprotocol/inspector@2.17.0 --cli`) | 16/16 pass, [test-output/inspector-cli.txt](test-output/inspector-cli.txt) |

## Screenshots

Taken from the MCP Inspector web UI (v2.17.0) connected to this server and the mock (`scripts/screenshots.mjs`, Playwright + Chrome):

1. [list_records](screenshots/01-list-records.png): first page of sample records
2. [add_note, then get_record](screenshots/02-note-added-get-record.png): the new note in the record's history
3. [get_record with an unknown id](screenshots/03-not-found-error.png): readable tool error

## Files

```
src/server.ts            MCP server (stdio), four tools
src/mock-crm.ts          local mock CRM API, sample data only
data/crm-sample.json     18 synthetic records
tests/tools.test.mjs     end-to-end tool tests (node:test)
scripts/inspector-check.mjs   Inspector CLI checks
scripts/screenshots.mjs  gallery screenshots
inspector.config.json    Inspector / MCP client config for the demo
SECURITY.md              security review, setup duties, remaining risk
CHANGELOG.md             version history
```

## Version, updates and support

Version 1.0.0 (2026-12-07), documentation updated 2026-12-08. Changes: [CHANGELOG.md](CHANGELOG.md).

**Updates.** Each update replaces the ZIP on the samples page (https://ternkiln-studio.netlify.app/samples/) and is listed in the CHANGELOG.md inside it. Code fixes get a new version number; documentation-only changes keep the number and are listed by date. To see whether your copy is current, compare the top entry of CHANGELOG.md in that ZIP with the one in your copy. If your copy runs fewer than 25 tests in `npm test`, it is the first copy from before 2026-12-07 19:48 UTC: replace it.

**Support.** Questions, a bug or a security report: ternkilnstudio@gmail.com. Please include the version and the command you ran.

Sources and licences: [SOURCES.md](SOURCES.md). Licence: MIT ([LICENSE](LICENSE)).
