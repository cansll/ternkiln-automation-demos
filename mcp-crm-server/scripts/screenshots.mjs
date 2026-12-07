// Gallery screenshots from the real MCP Inspector UI (see README "Screenshots").
// 1) npm run build && node build/mock-crm.js 4010
// 2) MCP_AUTO_OPEN_ENABLED=false npx -y @modelcontextprotocol/inspector@2.17.0 --config inspector.config.json --server crm-demo-mcp
// 3) INSPECTOR_TOKEN=<auth token printed by step 2> NODE_PATH=$(npm root -g) node scripts/screenshots.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"); // require() honours NODE_PATH

const out = new URL("../screenshots/", import.meta.url).pathname;
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, colorScheme: "light" });
await page.goto(`http://127.0.0.1:6274?MCP_INSPECTOR_API_TOKEN=${process.env.INSPECTOR_TOKEN}`);
await page.waitForTimeout(2500);
await page.getByRole("switch").first().click({ force: true }); // connect
await page.getByText("Connected", { exact: false }).first().waitFor();
await page.getByText("Tools", { exact: true }).first().click();
await page.waitForTimeout(1500);

async function runTool(title, fields) {
  await page.getByRole("button", { name: new RegExp(title) }).first().click();
  await page.waitForTimeout(800);
  for (const [label, value] of Object.entries(fields)) {
    await page.getByRole("textbox", { name: new RegExp(`^${label}`) }).first().fill(value);
  }
  await page.getByRole("button", { name: "Execute Tool" }).click();
  await page.waitForTimeout(2000);
}

await runTool("List CRM records", {});
await page.screenshot({ path: `${out}01-list-records.png` });

await runTool("Add note to CRM record", { id: "C-1004", text: "Asked for a revised quote with annual billing.", author: "Inspector demo" });
await runTool("Get CRM record", { id: "C-1004" });
await page.screenshot({ path: `${out}02-note-added-get-record.png` });

await runTool("Get CRM record", { id: "C-9999" });
await page.screenshot({ path: `${out}03-not-found-error.png` });

await browser.close();
console.log("screenshots written to", out);
