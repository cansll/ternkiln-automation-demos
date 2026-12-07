# Security review: n8n support ticket triage

Reviewed: 2026-12-06 · Workflow file `workflow/support-ticket-triage.json`, rules `src/triage-rules.js` · n8n 2.49.9

This is a demo on sample data. The notes below describe what the workflow does to stay safe when you run it with real tickets, what you have to set up yourself, and what it does not protect against.

## Where untrusted input enters

| Input | Who controls it | Where it ends up |
|---|---|---|
| Webhook request body (`ticket_id`, `email`, `name`, `tier`, `subject`, `message`) | anyone who can reach the webhook URL and knows the secret | CSV files, `triage-log.jsonl`, the webhook answer, optionally a Google Sheet and a model prompt |
| Model answer (optional template node) | the model, which reads ticket text | `suggested_category` column of the review queue |
| `output_dir` in the Settings node | you | file paths the workflow writes to |

## Protections in the workflow

- **Webhook authentication.** The webhook node uses n8n Header Auth. A request without the right header gets HTTP 403 and starts no execution. The file ships without a credential: n8n refuses to publish the workflow until you create one, so it cannot go live open by accident.
- **No secrets in the file.** No credential ids, keys or tokens are stored in the workflow JSON; the Google Sheets and model nodes ship disabled and without credentials.
- **Field checks.** Every field must be text, within a length limit (64 / 254 / 120 / 32 / 200 / 5000 characters) and, for the ticket id and email, match a format. Anything else is answered with HTTP 422 and listed in `rejected.csv` with a problem code. Over-long input is cut before it is stored; control characters are removed.
- **Spreadsheet formula text.** A value that starts with `=`, `+`, `-`, `@`, tab or carriage return is stored with a leading apostrophe, so Excel, LibreOffice and Google Sheets show it as text instead of running it (CSV / formula injection). The Google Sheets template is set to cell format `RAW`, which never parses values as formulas.
- **Duplicates cannot be used to drop someone else's ticket by id alone.** A ticket is a duplicate only if the same id comes from the same sender again. The same id from another sender gets status `id_conflict` and goes to the review queue.
- **Model output is checked.** Only `billing`, `technical`, `shipping`, `account` or `other` is accepted; any other answer becomes `other`. The prompt marks the ticket as untrusted text. The model has no tools and its answer is used for nothing but that one column.
- **Code nodes** use no `eval`, no modules, no network calls and no environment variables. The duplicate memory holds ticket ids and a short fingerprint of the sender, not email addresses, and is capped at 5000 entries.
- **Errors.** A failed file write or an unknown status stops the run with a message that contains the output folder or the ticket id and status, never the ticket text or a credential.

Tests for each point: `tests/static.test.mjs` (section "security") and `tests/n8n-e2e.mjs` (real n8n: 403 without the secret, formula text, reused id, model output check).

## What you need to do

1. **Create the webhook secret** (README, step 2): a Header Auth credential with a long random value. It lives encrypted in your n8n database. Give it only to the system that sends tickets, and replace it if it may have leaked.
2. **Serve n8n over HTTPS.** The secret travels in a request header; on plain http anyone on the network path can read it.
3. **Least privilege for optional services.** Google: share only the one spreadsheet with the account or service account you connect. Model provider: use a key limited to this use, with a spending limit.
4. **Keep the output folder private.** The CSV files and the log contain customer names, email addresses and messages. Keep `N8N_RESTRICT_FILE_ACCESS_TO` narrow and decide how long you keep the files.
5. **Restrict who can edit the workflow** in n8n. Anyone with edit access can read ticket data and change the rules.
6. If the sender has fixed addresses, also set the webhook node option *IP(s) Allowlist*.

## Remaining risk

- **A caller who holds the secret is trusted.** It can send any number of tickets (the workflow has no rate limit; put one in your reverse proxy if you need it) and, if it knows a ticket id and the customer's email address in advance, it can send that ticket first so the real one is recorded as a duplicate in `rejected.csv`.
- **The secret is one shared value** compared by n8n as plain text. There is no per-sender identity and no request signing, so a recorded request can be replayed by anyone who captured it (HTTPS prevents the capture).
- **The sender fingerprint is not cryptographic.** It keeps addresses out of the stored list, but someone who can read n8n's database can test a guessed address against it.
- **Duplicate detection is best effort.** n8n saves the list when a run ends, so two copies sent within the same second can both pass, and the list forgets entries after 5000 tickets.
- **The apostrophe prefix changes the stored text** for the few values that start with `=`, `+`, `-` or `@` (for example an email address that starts with `+`). Programs that read the CSV files should strip one leading apostrophe.
- **With the model node enabled, ticket text is sent to your model provider.** A ticket can try to influence the model; the damage is limited to a wrong label out of five in the review queue.
- **n8n itself** (updates, user accounts, encryption key, backups) is outside this workflow and is yours to maintain.

Questions or a report: ternkilnstudio@gmail.com
