# Changelog

## 2.0.0 (2026-12-08)

- **AI agent arm, on by default:** n8n AI Agent with an OpenAI-compatible chat model (Base URL and key from your credential, model name from Settings) and two tools: `lookup_customer` (CRM, sender only) and `search_knowledge_base` (bundled articles). Strict JSON answer `{category, priority, draft_reply, confidence, used_tools}`, checked in a Code node; invalid JSON, model or HTTP errors, timeouts, tools outside the set, unsafe drafts and low confidence fall back to the rule result and mark the ticket `needs_review`. Drafts are only written to the output.
- **API integration arm without AI:** CRM lookup by HTTP Request with an API-key header from a credential, pagination, retry with backoff on 429 and 5xx, readable failure messages.
- **Notification:** optional JSON summary per run to a Slack-style incoming webhook.
- **Routing:** tickets are processed one at a time; `needs_review` tickets go to the review queue. New CSV columns (see README).
- **Settings:** `ai_enabled`, `model_name`, `min_confidence`, `crm_base_url`, `crm_max_pages`, `crm_max_attempts`, `notify_webhook_url`.
- Replaced the disabled "Suggest category (AI)" template with the agent arm. The Google Sheets template stays, disabled.
- Tests: local CRM and model stand-ins, hostile-ticket cases, `tests/n8n-e2e-live.mjs` for a capped run against a real endpoint.
- Live run once with `gemini-3.5-flash-lite` (6/6 `ok`, `test-output/live-run.md`); `tests/n8n-e2e-live.mjs` gains the optional `LIVE_TOOL_SIGNATURES=gemini` forwarder setting (off by default) and README notes model compatibility.
- Breaking: publishing now needs a model credential and a CRM credential while those nodes are enabled (README, "Switch the AI arm off").

## 1.0.0

- Rule-based triage: webhook with Header Auth, validation, duplicates, categories, priority, CSV files and a log, error branches.
