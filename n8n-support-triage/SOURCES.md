# Sources and dependencies

| What | Version | Licence | Used for |
|---|---|---|---|
| This demo (workflow JSON, rules, tests, sample data) | 1.0.0 | MIT | everything in this folder |
| [n8n](https://github.com/n8n-io/n8n) | 2.49.9 | Sustainable Use License (fair-code) | runtime; not bundled. You run the workflow in your own n8n under its licence. |
| Node.js | 22 (tests), 24 (n8n via npx) | MIT | test runner, n8n runtime |
| [Playwright](https://playwright.dev) | 1.63.0 | Apache-2.0 | screenshots only (optional) |

The workflow uses only built-in n8n nodes (Webhook, Manual Trigger, Code, Respond to Webhook, Edit Fields, Switch, Convert to File, Read/Write Files from Disk, Stop and Error, Sticky Note) plus two disabled templates (Google Sheets; Basic LLM Chain with a chat model node). No community nodes.

Sample data: written for this demo. Names are invented; email addresses use the reserved `example.com/.org/.net` domains.
