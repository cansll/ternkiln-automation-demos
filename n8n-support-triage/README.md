# DEMO: n8n support ticket triage with an AI agent and a CRM lookup (sample data)

> **Demo project.** Everything here runs on synthetic sample data. The tests use local stand-ins for the CRM and the chat model, so running them is free and needs no account, no API key and no internet. With your own model key the AI arm calls your model provider, billed to your own account.

A ticket arrives through a webhook protected by a secret header (or 13 sample tickets through a manual run). Rules validate it, catch duplicates and give it a category and priority. Then, one ticket at a time:

1. **API integration (no AI):** a plain HTTP step looks the sender up in a CRM-style REST API, with an API-key header from an n8n credential, pagination over the list endpoint, retry with backoff on 429 and 5xx, and a readable message when the CRM fails.
2. **AI agent:** n8n's AI Agent with an OpenAI-compatible chat model and two tools, `lookup_customer` (the same CRM, for this sender only) and `search_knowledge_base` (bundled help articles). It answers with strict JSON `{category, priority, draft_reply, confidence, used_tools}`.
3. **Answer check:** a Code node accepts the answer only if it is valid. Invalid JSON, a model or HTTP error, a timeout, an answer that names a tool outside the allowed set, an unsafe draft or low confidence fall back to the rule result and mark the ticket `needs_review`.

The draft reply is never sent anywhere. It is written to the CSV output for a person to read. At the end of each run, a short JSON summary can be posted to a Slack-style incoming webhook.

**LIVE RUN (2026-12-08 UTC, run once):** `gemini-3.5-flash-lite` on Google's OpenAI-compatible endpoint, n8n 2.49.9, 6 tickets (4 sample, 2 prompt-injection attempts): 6 `ai_status ok`, 0 `needs_review`, 13 model requests; `lookup_customer` and `search_knowledge_base` ran in n8n. The run went through the test forwarder with `LIVE_TOOL_SIGNATURES=gemini`: the forwarder adds back the provider signature Gemini 3 returns with each tool call, which n8n's OpenAI Chat Model node does not send back, and gives the second and later calls of a parallel turn (no signature of their own) Google's documented placeholder value. No other model was tried. Evidence: [test-output/live-run.md](test-output/live-run.md).

![Workflow canvas](screenshots/01-workflow-canvas.png)

## What it does

| Step | Node | Notes |
|---|---|---|
| Intake | `Webhook: new ticket` (POST `/webhook/support-ticket`) or `Manual test run` + `Load sample tickets` | n8n **Header Auth**: a request without your secret header gets HTTP 403 and starts nothing. |
| Validate + classify | `Validate and classify` (Code) | Required fields, types, length limits, ticket id and email format, duplicates, keyword categories `billing / technical / shipping / account`, priority `high / normal / low`, tags. Formula text is stored as plain text. Source: [src/triage-rules.js](src/triage-rules.js). |
| Answer the caller | `Respond to webhook` | JSON with the rule result. HTTP 422 for invalid tickets. The AI and CRM steps run after the answer. |
| Settings | `Settings` | `output_dir`, `ai_enabled`, `model_name`, `min_confidence`, `crm_base_url`, `crm_max_pages`, `crm_max_attempts`, `notify_webhook_url`. |
| Per ticket | `Loop over tickets` | One ticket per round, so each ticket gets its own CRM lookup and agent call. |
| CRM lookup | `Prepare CRM lookup`, `CRM: next step`, `CRM: request page`, `CRM: get customers` (HTTP Request), `CRM: check response`, `CRM: wait (backoff)` | `GET {crm_base_url}/customers?email=...&page=N`. Pages until the CRM reports no next page (at most `crm_max_pages`). 429 and 5xx are retried (Retry-After if sent, otherwise 1 s, 2 s, ...; at most `crm_max_attempts` tries). Any other failure gives a message such as `CRM lookup failed: GET /customers page 1 answered HTTP 503 Service Unavailable 3 times ...` in `crm_note`; the ticket goes on without CRM data. Only valid tickets are looked up. Sources: [src/crm-prepare.js](src/crm-prepare.js), [src/crm-check.js](src/crm-check.js). |
| AI agent | `AI: build prompt`, `AI: run agent?`, `AI agent: triage` + `Chat model (OpenAI-compatible)`, `lookup_customer`, `search_knowledge_base` | Only valid tickets go to the agent, at most 4 agent steps per ticket. Sources: [src/ai-prompt.js](src/ai-prompt.js), [src/kb-search-tool.js](src/kb-search-tool.js), knowledge base [sample-data/knowledge-base.json](sample-data/knowledge-base.json). |
| Answer check | `Check agent answer` (Code) | See [Answer check](#answer-check). Source: [src/agent-answer.js](src/agent-answer.js). |
| Route | `Route by status` (Switch) | `ok` → triaged, `review` (rules could not place it, reused ticket id, or `needs_review`), `rejected` (duplicate or invalid), fallback `unexpected`. |
| Output | `Save triaged CSV`, `Save review queue CSV`, `Save rejected CSV`, `Append to triage-log.jsonl` | One CSV set per run, one JSON line per ticket in the log. |
| Notify | `Notify: build summary`, `Notify: URL set?`, `Notify: post summary` | Only if `notify_webhook_url` is set. Body `{text, blocks}` with counts and ticket ids, no email addresses or ticket text. Source: [src/notify-summary.js](src/notify-summary.js). |
| Optional template | `Append to Google Sheet` (disabled) | Enable it with your own Google credential; cell format stays `RAW`. |
| Error branches | `File write failed`, `Unexpected status`, `Notification failed` | Stop the run with a readable message, so n8n's error workflow can alert you. |

### Output columns

- `triaged-tickets_run-N.csv`: ticket, final `category` and `priority`, `ai_status`, `confidence`, `draft_reply`, `used_tools`, `crm_status`, `crm_customer_id`, `crm_plan`, `crm_note`.
- `review-queue_run-N.csv`: `reason` (`unknown_category`, `id_conflict` or `needs_review: <ai_status>`), `ai_status`, `ai_note`, the model's `ai_category`, the `rule_category`, `priority`, `confidence`, `draft_reply`, `used_tools`, CRM columns, email, subject, message.
- `rejected_run-N.csv` and `triage-log.jsonl` as before, the log with `route`, `needs_review`, `ai_status` and `crm_status` added.

### Answer check

| `ai_status` | When | What happens |
|---|---|---|
| `ok` | one JSON object with exactly the five keys, category and priority from the fixed lists, confidence a number from 0 to 1, a non-empty draft, `used_tools` equal to the tools that really ran, all from the allowed set | the model's category and priority are used |
| `model_error` | no answer: missing credential, wrong model name, HTTP error, timeout | rule result, `needs_review` |
| `invalid_json` | the answer is not one JSON object | rule result, `needs_review` |
| `invalid_answer` | a key, value or tool list is wrong | rule result, `needs_review` |
| `tool_not_allowed` | the answer names a tool outside `lookup_customer` and `search_knowledge_base` (a call to any other tool name is not run; an answer that names one is rejected) | rule result, `needs_review` |
| `unsafe_draft` | the draft held HTML, a link (also `www.`, `javascript:`, `mailto:` and bare domains), starts like a spreadsheet formula, or repeats the agent's instructions | the draft is cleaned (or removed), rule result, `needs_review` |
| `low_confidence` | confidence below `min_confidence` (default 0.6) | the draft is kept for the person, rule result, `needs_review` |
| `off` / `skipped` | `ai_enabled` is false / the ticket was rejected by the rules | rule result only |

## Import and run (about 15 minutes)

Tested with **n8n 2.49.9** (self-hosted). Not tested on n8n Cloud: files written to disk there are not guaranteed to be kept, so the CSV and log outputs need another destination there.

1. **Import:** in n8n, *Create workflow → ⋯ → Import from file* and pick [workflow/support-ticket-triage.json](workflow/support-ticket-triage.json). Or: `n8n import:workflow --input=workflow/support-ticket-triage.json`.
2. **Webhook secret:** open `Webhook: new ticket`, *Credential for Header Auth → Create new credential*. Name `X-Webhook-Secret`, value a long random string (for example `openssl rand -hex 32`).
3. **Output folder:** n8n 2.x only writes inside `N8N_RESTRICT_FILE_ACCESS_TO` (default `~/.n8n-files`). Create a folder there and put its absolute path in **Settings** → `output_dir`. The default fits the official Docker image (`/home/node/.n8n-files/support-triage-demo`).
4. **Your model:** see [Plug in your own model](#plug-in-your-own-model). Until then every valid ticket ends in the review queue with `ai_status` `model_error`, which is the fallback working.
5. **Your CRM (optional):** set `crm_base_url` in **Settings** and create a **Header Auth** credential with your CRM API key (for example name `X-Api-Key`) on `CRM: get customers` and `lookup_customer`. Your CRM's list endpoint must answer `GET /customers?email=<address>&page=<n>` with `{ "data": [ {id, email, plan, account_status} ], "next_page": <n or null> }`; adapt the URL, query and the fields read in `CRM: check response` if yours differs. Leave `crm_base_url` empty to skip the lookup.
6. **Sample run:** click *Execute workflow* on `Manual test run`. With the bundled model stand-in (below): 7 triaged, 2 in the review queue (the agent answers `other` for them), 4 rejected, 13 log lines. With your own model the split can differ, because a model may place a ticket differently than the rules. Rule results per ticket: [sample-data/expected-results.csv](sample-data/expected-results.csv).
7. **Notification (optional):** put a Slack incoming-webhook URL (or any endpoint that accepts JSON `{text}`) in `notify_webhook_url`.
8. **Webhook run:** publish the workflow, then send a ticket with your secret in the header:

   ```bash
   curl -X POST http://localhost:5678/webhook/support-ticket \
     -H 'content-type: application/json' \
     -H "X-Webhook-Secret: $SUPPORT_WEBHOOK_SECRET" \
     -d '{"ticket_id":"T-3001","email":"web.sample@example.com","subject":"Refund","message":"I need a refund for a double charge."}'
   # {"ticket_id":"T-3001","status":"ok","category":"billing","priority":"normal","problems":""}
   ```

   The answer holds the rule result; the agent's result lands in the CSV files a few seconds later. n8n publishes the workflow only when every enabled node has its credential (webhook secret, model, CRM key). Sending the same `ticket_id` from the same email address again returns `"status":"duplicate"`; the same id from a different address returns `"status":"id_conflict"` and goes to the review queue.

### Field rules

| Field | Rule | Problem codes |
|---|---|---|
| `ticket_id` | required, text, max 64 characters; letters, digits and `. _ : / # -`, starting with a letter or digit | `missing_ticket_id`, `invalid_type_ticket_id`, `too_long_ticket_id`, `invalid_ticket_id` |
| `email` | required, text, max 254, shaped like `name@domain.tld` | `missing_email`, `invalid_type_email`, `too_long_email`, `invalid_email` |
| `subject`, `message` | required, text, max 200 / 5000 | `missing_...`, `invalid_type_...`, `too_long_...` |
| `name`, `tier` | optional, text, max 120 / 32 | `invalid_type_...`, `too_long_...` |

A value that starts with `=`, `+`, `-` or `@` is stored with a leading apostrophe, so spreadsheets show it as text instead of running it.

## Plug in your own model

The chat model node speaks the OpenAI Chat Completions API, which OpenAI and many other providers and local model servers offer.

1. Open `Chat model (OpenAI-compatible)`, *Credential → Create new credential* (type **OpenAI**). Paste your API key and set **Base URL** to your provider's OpenAI-compatible address, for example `https://api.openai.com/v1`, your provider's `/v1` URL, or a local server such as `http://localhost:11434/v1`. For a local server without a key, enter any placeholder.
2. In **Settings**, set `model_name` to a model your provider serves **that supports tool calling** (check your provider's model list; the file ships with the placeholder `your-model-name`).
3. Run the sample once and read `ai_status` in the CSV files. `model_error` with a note such as "model not found" or "401" points at the model name or the key.

No temperature, token limit or reasoning setting is set, so the provider's defaults apply. The node has a 60-second timeout and one retry, and the agent stops after 4 steps per ticket. Model usage is billed to your own provider account. In the tests each valid ticket takes two model requests (tool calls, then the answer); a model that keeps calling tools is stopped after 4 requests (the 4-step limit) and the ticket is marked `needs_review`.

To try the AI arm and the CRM step without any account, run the bundled stand-ins and point the workflow at them: `node tests/mock-model.mjs` (Base URL `http://127.0.0.1:3011/v1`, any key, any model name) and `node tests/mock-crm.mjs` (`crm_base_url` `http://127.0.0.1:3010/v1`, header `X-Api-Key: demo-crm-key`). Their answers come from fixed rules, not from a language model.

### Model compatibility

The model node speaks OpenAI-style Chat Completions with tool calling. Providers that need an extra field sent back with each tool call (Gemini 3 thought signatures) do not finish the tool round through this node as shipped: n8n sends the tool call back without that field and the provider rejects the request. For such a provider, connect n8n's own chat model node for it (for example Google Gemini Chat Model) to the agent instead; that setup was not run here. The live run above used a test-only forwarder to add the field back. No other models were tried.

## Switch the AI arm off

Set `ai_enabled` to `false` in **Settings**. Tickets then get the rule result only, exactly as without the AI arm: the sample run gives 7 triaged, 2 review, 4 rejected, and no model request is made. n8n still asks for a model credential before publishing while the AI nodes are enabled; if you do not want to create one, also deactivate `AI agent: triage`, `Chat model (OpenAI-compatible)`, `lookup_customer` and `search_knowledge_base` (right-click → *Deactivate*).

## Security

What is checked, which ticket fields go to the model provider, what prompt injection can and cannot do, and what stays your responsibility: [SECURITY.md](SECURITY.md).

## Tests

| Command | What it checks | Result |
|---|---|---|
| `node --test tests/static.test.mjs` | No n8n, no network. JSON built from `src/`, no credentials, AI arm on, node type versions, connections, every loop path returns, rules for all 13 sample tickets, the answer check (valid answers, 17 invalid ones, HTML, links, formulas, repeated instructions, low confidence), the prompt (no email or name, ticket kept inside one JSON value), CRM pagination, retry and messages, knowledge-base tool, notification body, Code nodes without `eval`, modules or network | 33/33 pass, [test-output/static-tests.txt](test-output/static-tests.txt) |
| `node tests/n8n-e2e.mjs` | In a real local n8n 2.49.9 with the local CRM and model stand-ins: AI run (7 / 2 / 4, every valid ticket validated, tools ran in n8n), CRM key header, pagination, model requests without email or name, notification; missing output folder; AI arm off (rule results unchanged); the file as shipped (no credentials: falls back, cannot be published); production webhook: 403 without the secret, the 9 earlier webhook cases, prompt injection (reveal instructions, other customer, unlisted tool, formula and HTML, send data to a URL), invalid JSON, low confidence, model HTTP error and timeout, CRM 429 then success, CRM down | all pass, [test-output/n8n-e2e.txt](test-output/n8n-e2e.txt) and the sample run's CSV and log files next to it |
| `node tests/n8n-e2e-live.mjs` | The same flow against a real OpenAI-compatible endpoint (`LIVE_BASE_URL`, `LIVE_MODEL`, `LIVE_API_KEY`). Hard limits in code: 6 tickets, 40 model requests, stops at the first 4xx other than 429. Writes `test-output/live-run.md`: date, model, per ticket the input, tool calls, final answer and check result; no key, no headers | Status: see the live run line at the top. A dry run against the local model stand-in: [test-output/live-run-mock.md](test-output/live-run-mock.md) |

The end-to-end tests start n8n through `npx -p node@24 -p n8n@2.49.9 n8n` (first run downloads n8n, a few minutes and a few GB); set `N8N_CMD` to use an installed n8n. After that download they need no network: they use a throwaway n8n home in `.test-run/` with random secrets made for that run, and delete it afterwards.

After editing anything in `src/` or `sample-data/`, rebuild the workflow file with `node scripts/build-workflow.mjs`.

## Screenshots

Taken from the local n8n editor after the end-to-end test, with the AI arm and CRM step pointed at the local stand-ins (`scripts/screenshots.mjs`, Playwright + Chrome):

1. [Workflow canvas](screenshots/01-workflow-canvas.png): rules, CRM loop, AI agent with chat model and two tools, answer check, outputs
2. [Sample run in the executions view](screenshots/02-sample-run-execution.png): 13 tickets in, 7 / 2 / 4 out
3. [Triaged tickets](screenshots/03-triage-output.png): category, priority, `ai_status`, confidence, draft reply, tools and CRM data per ticket

## Files

```
workflow/support-ticket-triage.json   import this into n8n
src/                                  Code node sources (rules, CRM step, prompt, answer check, tool, notification)
sample-data/tickets.json              13 synthetic tickets
sample-data/knowledge-base.json       6 synthetic help articles for the knowledge-base tool
sample-data/expected-results.csv      expected rule status/category/priority per ticket
scripts/build-workflow.mjs            builds the workflow JSON from src/ and sample-data/
scripts/screenshots.mjs               gallery screenshots from a running local n8n
tests/                                static, end-to-end and live tests; local CRM and model stand-ins
SECURITY.md                           security review, setup duties, remaining risk
CHANGELOG.md                          versions
test-output/                          output of the last test run
```

Sources and licences: [SOURCES.md](SOURCES.md). Licence: MIT ([LICENSE](LICENSE)).
