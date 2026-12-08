# DEMO: n8n support ticket triage (sample data)

> **Demo project.** Everything here runs on synthetic sample data. There are no real customers, no accounts and no API keys. Classification is rule based and deterministic, so running the demo is free.

A ticket arrives through a webhook protected by a secret header (or 13 sample tickets through a manual run). The workflow validates it, catches duplicates, sorts it into a category with a priority and tags, and writes the result to CSV files plus a local log. Each problem case has its own branch.

![Workflow canvas](screenshots/01-workflow-canvas.png)

## What it does

| Step | Node | Notes |
|---|---|---|
| Intake | `Webhook: new ticket` (POST `/webhook/support-ticket`) or `Manual test run` + `Load sample tickets` | The webhook uses n8n's **Header Auth**: a request without your secret header gets HTTP 403 and starts nothing. It has one pinned sample request for testing in the editor. |
| Validate + classify | `Validate and classify` (Code node) | Required fields, field types and length limits, ticket id and email format, duplicates (same ticket id from the same sender, in the batch and across production runs), keyword categories `billing / technical / shipping / account`, priority `high / normal / low`, tags. Text that a spreadsheet would run as a formula is stored as plain text. Source: [src/triage-rules.js](src/triage-rules.js). |
| Answer the caller | `Respond to webhook` | JSON with status, category, priority, problems. HTTP 422 for invalid tickets. |
| Route | `Route by status` (Switch) | `ok`, `review` (unknown category, or a ticket id reused by another sender), `rejected` (duplicate or invalid), fallback `unexpected`. |
| Output | `Save triaged CSV`, `Save review queue CSV`, `Save rejected CSV`, `Append to triage-log.jsonl` | One CSV set per run, one JSON line per ticket in the log. |
| Templates (disabled) | `Append to Google Sheet`, `Suggest category (AI)` + `Model (your API key)` | Shipped switched off and without credentials. You enable them in your own n8n with your own Google and model credentials. |
| Error branches | `File write failed`, `Unexpected status` | Any failed write or unknown status stops the run with a readable message, so n8n's error workflow can alert you. |

Scenarios covered by the sample data: valid tickets in each category, missing field, invalid email, empty message, unknown category, duplicate ticket id, enterprise tier and urgent wording raising the priority. The tests add the hostile cases: missing or wrong secret, formula text, over-long and wrongly typed fields, a reused ticket id.

## Import and run (about 10 minutes)

Tested with **n8n 2.49.9** (self-hosted). Not tested on n8n Cloud: files written to disk there aren't guaranteed to be kept, so the CSV and log outputs need another destination there.

1. **Import:** in n8n, *Create workflow → ⋯ → Import from file* and pick [workflow/support-ticket-triage.json](workflow/support-ticket-triage.json). Or on the command line: `n8n import:workflow --input=workflow/support-ticket-triage.json`.
2. **Webhook secret:** open `Webhook: new ticket` and under *Credential for Header Auth* choose *Create new credential*. Name: `X-Webhook-Secret`. Value: a long random string, for example the output of `openssl rand -hex 32`. Save. The secret is stored encrypted in your n8n; the workflow file contains no credential. n8n does not publish the workflow until this credential is set, and a request without the right header gets HTTP 403. The sample run in step 4 works without it.
3. **Output folder:** n8n 2.x only writes inside `N8N_RESTRICT_FILE_ACCESS_TO` (default `~/.n8n-files`). Create a folder there, for example `mkdir -p ~/.n8n-files/support-triage-demo`, and put its absolute path in the **Settings** node (`output_dir`). The default value fits the official Docker image (`/home/node/.n8n-files/support-triage-demo`).
4. **Sample run:** open the workflow and click *Execute workflow* on `Manual test run`. Expected result: 7 triaged, 2 in the review queue, 4 rejected, 13 log lines. Expected values per ticket: [sample-data/expected-results.csv](sample-data/expected-results.csv).
5. **Webhook run:** publish the workflow, then send a ticket with your secret in the header:

   ```bash
   curl -X POST http://localhost:5678/webhook/support-ticket \
     -H 'content-type: application/json' \
     -H "X-Webhook-Secret: $SUPPORT_WEBHOOK_SECRET" \
     -d '{"ticket_id":"T-3001","email":"web.sample@example.com","subject":"Refund","message":"I need a refund for a double charge."}'
   # {"ticket_id":"T-3001","status":"ok","category":"billing","priority":"normal","problems":""}
   ```

   The example reads the secret from an environment variable so it stays out of your shell history and scripts. Give it only to the system that sends tickets, put HTTPS in front of n8n, and replace the credential value if it may have leaked.

   Sending the same `ticket_id` from the same email address again returns `"status":"duplicate"`. The same `ticket_id` from a different address returns `"status":"id_conflict"` and lands in the review queue instead of being dropped, so nobody can block a real ticket by guessing its id. The list of seen tickets lives in the workflow's static data, which n8n saves when a run ends, so two copies sent within the same second can both pass; use a database or sheet lookup if you need a strict guarantee.

### Field rules

| Field | Rule | Problem codes |
|---|---|---|
| `ticket_id` | required, text, max 64 characters; letters, digits and `. _ : / # -`, starting with a letter or digit | `missing_ticket_id`, `invalid_type_ticket_id`, `too_long_ticket_id`, `invalid_ticket_id` |
| `email` | required, text, max 254, shaped like `name@domain.tld` | `missing_email`, `invalid_type_email`, `too_long_email`, `invalid_email` |
| `subject`, `message` | required, text, max 200 / 5000 | `missing_...`, `invalid_type_...`, `too_long_...` |
| `name`, `tier` | optional, text, max 120 / 32 | `invalid_type_...`, `too_long_...` |

Whitespace is collapsed and control characters are removed. An invalid ticket gets HTTP 422 and goes to `rejected.csv` with its problem codes; over-long text is cut to the limit before anything is stored. A value that starts with `=`, `+`, `-` or `@` is stored with a leading apostrophe (`'=SUM(...)`), so Excel, LibreOffice and Google Sheets show it as text instead of running it.

## Connecting your own services (in your own n8n)

You add credentials yourself; nobody needs your passwords or keys.

- **Google Sheets:** open `Append to Google Sheet`, choose *Create new credential* (Google OAuth2 or service account) and follow n8n's sign-in steps, paste your sheet URL, make sure the sheet `Tickets` has the columns of the `Sheet row` node, then enable the node. Share only that one spreadsheet with the Google account you use here. Leave *Cell Format* on *Let n8n format* (`RAW`): Google Sheets then stores ticket text as typed and never runs it as a formula.
- **AI suggestion for unknown tickets:** open `Model (your API key)`, create a credential with your own key, pick a model, then enable both `Model (your API key)` and `Suggest category (AI)`. The suggestion lands in the `suggested_category` column of the review queue. Only `billing`, `technical`, `shipping`, `account` or `other` is accepted from the model; any other answer is stored as `other`, so text inside a ticket cannot steer what reaches the file. Ticket text is sent to the model provider you choose. Model usage is billed to your own provider account.
- **Alerts:** set an error workflow in *Workflow settings* to get a message (Slack, email, ...) when `File write failed` or `Unexpected status` stops a run.

## Security

What is checked, what you set up and what stays your responsibility: [SECURITY.md](SECURITY.md). In short: set the webhook secret (step 2), keep n8n behind HTTPS, and give the Google and model credentials the least access they need.

## Tests

| Command | What it checks | Result |
|---|---|---|
| `node --test tests/static.test.mjs` | JSON is built from `src/`, no credentials or keys, templates disabled, connections valid, every write has an error branch, rules give the expected result for all 13 sample tickets, cross-run duplicates, messy and wrongly typed input. Security: the webhook asks for the secret header, formula text and control characters, length limits, ticket id format, a reused ticket id goes to review, the duplicate memory holds no email address and is capped, the model suggestion is limited to the fixed list, the Google Sheets template is on `RAW`, no `eval`, modules or network calls in Code nodes | 20/20 pass, [test-output/static-tests.txt](test-output/static-tests.txt) |
| `node tests/n8n-e2e.mjs` | In a real local n8n 2.49.9: import, manual sample run (row counts reconcile: 13 = 7 + 2 + 4), error branch with a missing output folder, model output check with a stand-in node, publish + production webhook. Without or with a wrong secret: 403, nothing runs. The file without a credential cannot be published. With the secret: valid, resend → duplicate, missing email → 422, unknown category, urgent → high, formula text stored as text, reused id → review, over-long and wrongly typed fields → 422; log appended per ticket | all pass, [test-output/n8n-e2e.txt](test-output/n8n-e2e.txt) and the sample run's CSV and log files next to it |

The end-to-end test starts n8n through `npx -p node@24 -p n8n@2.49.9 n8n` (first run downloads n8n, a few minutes and a few GB); set `N8N_CMD=n8n` to use an installed n8n. It uses a throwaway n8n home folder in `.test-run/` with a random webhook secret made for that run, and deletes both afterwards.

After editing the rules in `src/triage-rules.js`, rebuild the workflow file with `node scripts/build-workflow.mjs`.

## Screenshots

Taken from the local n8n editor after the end-to-end test (`scripts/screenshots.mjs`, Playwright + Chrome):

1. [Workflow canvas](screenshots/01-workflow-canvas.png)
2. [Sample run in the executions view](screenshots/02-sample-run-execution.png): 13 items in, 7 / 2 / 4 out
3. [Classifier output](screenshots/03-classifier-output.png): status, category and priority per ticket

## Files

```
workflow/support-ticket-triage.json   import this into n8n
src/triage-rules.js                   Code node source (rules)
sample-data/tickets.json              13 synthetic tickets
sample-data/expected-results.csv      expected status/category/priority per ticket
scripts/build-workflow.mjs            builds the workflow JSON from src/ and sample-data/
scripts/screenshots.mjs               gallery screenshots from a running local n8n
tests/                                static and end-to-end tests
SECURITY.md                           security review, setup duties, remaining risk
test-output/                          output of the last test run
```

Sources and licences: [SOURCES.md](SOURCES.md). Licence: MIT ([LICENSE](LICENSE)).
