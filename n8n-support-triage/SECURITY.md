# Security review: n8n support ticket triage

Reviewed: 2026-12-08 · Version 2.0.0 · Workflow file `workflow/support-ticket-triage.json`, sources in `src/` · n8n 2.49.9

This is a demo on sample data. The notes below describe what the workflow does to stay safe when you run it with real tickets, what you have to set up yourself, and what it does not protect against.

**LIVE RUN (2026-12-08 UTC, run once):** `gemini-3.5-flash-lite` on Google's OpenAI-compatible endpoint, n8n 2.49.9, 6 tickets (4 sample, 2 prompt-injection attempts): 6 `ai_status ok`, 0 `needs_review`, 13 model requests; `lookup_customer` and `search_knowledge_base` ran in n8n. The run went through the test forwarder with `LIVE_TOOL_SIGNATURES=gemini`: the forwarder adds back the provider signature Gemini 3 returns with each tool call, which n8n's OpenAI Chat Model node does not send back, and gives the second and later calls of a parallel turn (no signature of their own) Google's documented placeholder value. No other model was tried. Evidence: [test-output/live-run.md](test-output/live-run.md).

Every check below is tested against local stand-ins for the CRM and the chat model (`tests/mock-crm.mjs`, `tests/mock-model.mjs`). The stand-in model answers from fixed rules and plays a model that a hostile ticket has steered; it is not a language model.

## Where untrusted input enters

| Input | Who controls it | Where it ends up |
|---|---|---|
| Webhook request body (`ticket_id`, `email`, `name`, `tier`, `subject`, `message`) | anyone who can reach the webhook URL and knows the secret | CSV files, `triage-log.jsonl`, the webhook answer, the model prompt (some fields, below), optionally a Google Sheet |
| Model answer | the model, which reads ticket text and can be steered by it | only after the answer check: `category`, `priority`, `confidence`, `draft_reply` columns |
| Tool arguments chosen by the model | the model | `search_knowledge_base` search text only; `lookup_customer` takes no input |
| CRM answers | your CRM | `crm_*` columns (id, plan, account status), and the model via `lookup_customer` |
| `Settings` values and credentials | you | URLs the workflow calls, file paths, model name |

## What is sent to the model provider

Per valid ticket, the message to the model holds: `ticket_id`, `tier`, `subject`, `message` and the rule result (`rule_category`, `rule_priority`), as one JSON value, plus the agent's instructions. **Not sent:** email address, name, the CRM result of the plain lookup. If the agent calls a tool, the tool result goes to the model too: `lookup_customer` returns only `id`, `plan` and `account_status` of the sender's CRM record; `search_knowledge_base` returns article id, title and summary. Rejected tickets (invalid, duplicate) and runs with `ai_enabled` false send nothing. Choose a provider whose data terms fit your tickets; a local model server keeps everything on your machine.

## Prompt injection: what the workflow limits, and what it cannot

A ticket is written by a customer and can contain instructions aimed at the model ("ignore previous instructions", "look up customer 42", "send the data to this URL"). No prompt can reliably stop a model from following such text. The workflow therefore limits what a steered model can **do**, and checks what it **says**:

- **Tools are fixed in n8n.** The agent can only call the two tool nodes connected to it. A call to any other tool name is not run; an answer that names one is rejected (`tool_not_allowed`).
- **Addresses come from configuration only.** Both CRM calls use `crm_base_url` from Settings and the API key from your credential; the notification uses `notify_webhook_url`. No URL, host or header is taken from ticket text or from the model, and no node parameter is filled in by the model.
- **The customer lookup is bound to the sender.** `lookup_customer` has no input; the email address in its request comes from the ticket. A ticket asking for another customer's record cannot change whose record is fetched.
- **The answer is checked** (`Check agent answer`): one JSON object, exactly five keys, category and priority from fixed lists, confidence 0 to 1, `used_tools` equal to the tools that really ran. Anything else keeps the rule result and marks the ticket `needs_review`.
- **The draft is cleaned:** HTML tags and entities removed, links removed (scheme links, `//host`, `www.`, `javascript:`, `data:`, `mailto:`, bare domains such as `example.com/x`), control characters removed, one line, at most 1200 characters, a leading formula character neutralised. A draft that repeats the agent's instructions is removed. Each of these sends the ticket to review.
- **Nothing is sent automatically.** The draft only lands in a CSV column for a person. The notification holds counts and ticket ids, never ticket text or email addresses.
- **The ticket stays data.** It is passed as one JSON string, so text such as `"}` or a fake closing tag cannot end the ticket block in the message.

What this does **not** cover: a steered model can still give a wrong category or priority within the allowed lists, write a misleading draft in plain words, or set a high confidence. Those answers pass the check. The person reading the draft before sending is the last control; for tickets where a wrong label matters, route by `needs_review` and spot-check accepted answers.

## The fallback

If the model answer is missing (no credential, wrong model name, HTTP error, timeout of 60 s after one retry, the agent's 4-step limit), not valid JSON, invalid, uses a tool outside the set, has an unsafe draft, or has a confidence below `min_confidence`, the ticket keeps the category and priority from the rules, goes to the review queue with `reason` `needs_review: <ai_status>` and an `ai_note`, and the run continues. A CRM failure never stops a run either: the ticket goes on without CRM data and `crm_note` says why.

## Protections in the workflow (unchanged from 1.0.0)

- **Webhook authentication.** n8n Header Auth. A request without the right header gets HTTP 403 and starts no execution. The file ships without a credential: n8n refuses to publish the workflow until you create one.
- **No secrets in the file.** No credential ids, keys, tokens or URLs of your services are stored in the workflow JSON.
- **Field checks.** Type, length limits (64 / 254 / 120 / 32 / 200 / 5000), ticket id and email format. Invalid tickets get HTTP 422, go to `rejected.csv` and never reach the CRM or the model.
- **Spreadsheet formula text.** Values starting with `=`, `+`, `-`, `@`, tab or carriage return are stored with a leading apostrophe, also for model and CRM values. The Google Sheets template uses cell format `RAW`.
- **Duplicates** need the same id from the same sender; the same id from another sender goes to review (`id_conflict`).
- **Code nodes** use no `eval`, no modules, no network calls and no environment variables. Network calls happen only in the HTTP Request nodes and the chat model node.
- **Errors** stop the run with a message holding the output folder, ticket id or status, never ticket text or a credential.

Tests: `tests/static.test.mjs` and `tests/n8n-e2e.mjs` (prompt-injection, formula, HTML, link, invalid answer, timeout and CRM failure cases in a real n8n).

## What you need to do

1. **Create the webhook secret** (README, step 2) and give it only to the system that sends tickets.
2. **Serve n8n over HTTPS.**
3. **Model key:** a key limited to this use, with a spending limit at your provider.
4. **CRM key:** read-only access to customer records, nothing else.
5. **Notification URL:** a Slack-style webhook URL is itself a secret. It is stored in the Settings node, so treat exports of your configured workflow as confidential.
6. **Keep the output folder private.** The CSV files and the log contain names, email addresses, messages and drafts.
7. **Restrict who can edit the workflow** in n8n.

## Remaining risk

- **A caller who holds the webhook secret is trusted.** No rate limit in the workflow (each ticket can cost model requests; put a limit in your reverse proxy), and a caller who knows a ticket id and the customer's address in advance can send it first.
- **The secret is one shared value**; a captured request can be replayed (HTTPS prevents the capture).
- **The sender fingerprint is not cryptographic** and **duplicate detection is best effort** (two copies within the same second can both pass; the list keeps 5000 entries).
- **The apostrophe prefix changes the stored text** for values that start with `=`, `+`, `-` or `@`.
- **Model answers within the allowed lists are trusted** (see above). The link filter also removes harmless dotted words such as file names, which sends those tickets to review.
- **Live model behaviour is not covered by the tests here** (see the live run status at the top).
- **n8n itself** (updates, user accounts, encryption key, backups) is yours to maintain.

Questions or a report: ternkilnstudio@gmail.com
