# Sources and dependencies

| What | Version | Licence | Used for |
|---|---|---|---|
| This demo (workflow JSON, Code node sources, tests, local stand-ins, sample data) | 2.0.0 | MIT | everything in this folder |
| [n8n](https://github.com/n8n-io/n8n) | 2.49.9 | Sustainable Use License (fair-code) | runtime; not bundled. You run the workflow in your own n8n under its licence. |
| Node.js | 22 (tests), 24 (n8n via npx) | MIT | test runner, local stand-ins, n8n runtime |
| [Playwright](https://playwright.dev) | 1.63.0 | Apache-2.0 | screenshots only (optional) |

No npm packages are added: the tests, the CRM and model stand-ins and the live-run forwarder use only Node.js built-in modules.

The workflow uses only nodes that ship with n8n 2.49.9, at these type versions (read from the installed packages `n8n-nodes-base` and `@n8n/n8n-nodes-langchain`):

| Node | Type | Version |
|---|---|---|
| AI Agent | `@n8n/n8n-nodes-langchain.agent` | 3.1 |
| OpenAI Chat Model (OpenAI-compatible endpoints through its Base URL) | `@n8n/n8n-nodes-langchain.lmChatOpenAi` | 1.3 |
| Code Tool (`search_knowledge_base`) | `@n8n/n8n-nodes-langchain.toolCode` | 1.3 |
| HTTP Request Tool (`lookup_customer`) | `n8n-nodes-base.httpRequestTool` | 4.5 |
| HTTP Request (CRM lookup, notification) | `n8n-nodes-base.httpRequest` | 4.5 |
| Loop Over Items | `n8n-nodes-base.splitInBatches` | 3 |
| Wait (backoff) | `n8n-nodes-base.wait` | 1.1 |

Also: Webhook, Manual Trigger, Code, Respond to Webhook, Edit Fields, Switch, Convert to File, Read/Write Files from Disk, Stop and Error, Sticky Note, and the disabled Google Sheets template. No community nodes.

Sample data: written for this demo. Names are invented; email addresses use the reserved `example.com/.org/.net` domains. The knowledge-base articles and CRM records are invented too.
