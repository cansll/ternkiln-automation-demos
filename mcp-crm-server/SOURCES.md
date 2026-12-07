# Sources and dependencies

| Package | Version | Licence | Used for |
|---|---|---|---|
| This demo (server, mock, tests, sample data) | 1.0.0 | MIT | everything in this folder |
| [@modelcontextprotocol/sdk](https://github.com/modelcontextprotocol/typescript-sdk) | 1.32.2 | MIT | MCP server and test client |
| [zod](https://github.com/colinhacks/zod) | 4.6.7 | MIT | input schemas |
| [typescript](https://github.com/microsoft/TypeScript) | 5.9.3 | Apache-2.0 | build (dev) |
| @types/node | 22.x | MIT | build (dev) |
| [@modelcontextprotocol/inspector](https://github.com/modelcontextprotocol/inspector) | 2.17.0 | Apache-2.0 / MIT (licence transition stated in its LICENSE) | manual testing and CLI checks via `npx`; not a dependency |
| [Playwright](https://playwright.dev) | 1.63.0 | Apache-2.0 | screenshots only (optional) |

Production dependency tree (`npm ls --omit=dev --all`, 95 packages): 85 MIT, 7 ISC, 2 BSD-3-Clause, 1 BSD-2-Clause. No copyleft licences. Exact versions are pinned in `package-lock.json`.

Sample data: written for this demo. People and companies are invented; email addresses use the reserved `example.com` domain.
