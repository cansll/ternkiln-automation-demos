# Automation demos (sample data)

> **Demo projects.** Three small, working examples of automation work. They run on synthetic sample data only: no real customers, no accounts, no API keys, nothing that costs money to run.

| Demo | What it shows | Stack | Tests |
|---|---|---|---|
| [n8n-support-triage](n8n-support-triage/) | Webhook with a secret header or batch intake → validation → duplicate check → deterministic classification and priority → CSV outputs and a local log, with error branches. Google Sheets and AI steps included as disabled templates for your own credentials. | n8n 2.49.9 | 20 static + end-to-end run in a real local n8n |
| [mcp-crm-server](mcp-crm-server/) | MCP server with four validated tools (list, search, read, add note) over a CRM REST API, wired to a local mock with sample data. | TypeScript, MCP SDK 1.32 | 25 client tests + 16 MCP Inspector CLI calls |
| [sheets-sales-cleanup](sheets-sales-cleanup/) | 80 messy orders → clean table, exceptions list, formula summary, dashboard, weekly report email (dry run) and a weekly trigger. Same rules for Google Sheets and Excel. | Apps Script, openpyxl | 16 Node + 7 workbook tests (LibreOffice recalculation) |

Each folder has its own README (setup, how to connect your own services, tests), `SECURITY.md` (what is checked, what you set up, remaining risk), `LICENSE` (MIT), `SOURCES.md` (dependencies and licences), `test-output/` from the last run and three screenshots taken from the running demo.

Questions or a similar project: ternkilnstudio@gmail.com

Licence: MIT ([LICENSE](LICENSE)).
