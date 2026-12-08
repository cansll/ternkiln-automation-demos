// Takes the three gallery screenshots from a running local n8n (see README "Screenshots").
// Needs Playwright with Chrome: NODE_PATH=$(npm root -g) node scripts/screenshots.mjs
// Env: N8N_URL (default http://127.0.0.1:5688), N8N_DEMO_EMAIL, N8N_DEMO_PASSWORD (local demo owner only).
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright"); // require() honours NODE_PATH

const base = process.env.N8N_URL ?? "http://127.0.0.1:5688";
const id = process.env.N8N_WORKFLOW_ID ?? "b1DemoTriage0001";
const out = new URL("../screenshots/", import.meta.url).pathname;
const browser = await chromium.launch({ channel: process.env.PW_CHANNEL ?? "chrome" });
const context = await browser.newContext({ viewport: { width: 1600, height: 1200 }, colorScheme: "light" });
const page = await context.newPage();

const login = await context.request.post(`${base}/rest/login`, {
  data: { emailOrLdapLoginId: process.env.N8N_DEMO_EMAIL, password: process.env.N8N_DEMO_PASSWORD },
});
if (!login.ok()) throw new Error(`login failed: ${login.status()}`);

async function settle() {
  await page.waitForTimeout(2500);
  for (const label of ["Close", "Dismiss", "Got it", "Skip", "Maybe later"]) {
    const b = page.getByRole("button", { name: label, exact: true });
    if (await b.count()) await b.first().click().catch(() => {});
  }
  await page.keyboard.press("Escape").catch(() => {});
  await page.waitForTimeout(800);
}

// 1) canvas
await page.goto(`${base}/workflow/${id}`);
await page.waitForSelector(".vue-flow__node", { timeout: 60000 });
await settle();
await page.keyboard.press("Shift+1").catch(() => {}); // zoom to fit
await page.waitForTimeout(1000);
await page.screenshot({ path: `${out}01-workflow-canvas.png` });

// 2) the sample run (AI arm and CRM step on, local stand-ins), from the executions list
const execs = await (await context.request.get(`${base}/rest/executions?filter=${encodeURIComponent(JSON.stringify({ workflowId: id }))}&limit=50`)).json();
const list = execs.data?.results ?? execs.data ?? [];
const manual = list.filter((e) => e.mode === "cli" || e.mode === "manual").sort((a, b) => Number(a.id) - Number(b.id))[0] ?? list.at(-1);
await page.goto(`${base}/workflow/${id}/executions/${manual.id}`);
await page.waitForTimeout(6000);
await settle();
await page.screenshot({ path: `${out}02-sample-run-execution.png` });

// 3) the output table: the 7 triaged tickets with the agent's category, priority, draft reply, tools and CRM data
const sel = '.vue-flow__node:has-text("Triaged row")';
const scope = (await page.locator(sel).count()) ? page : page.frameLocator("iframe").first();
await scope.locator(sel).first().dblclick({ timeout: 15000 });
await page.waitForTimeout(2500);
// Widen the output panel: drag the parameter panel's handle to the left edge, so the table shows its columns.
const handle = page.locator('[data-test-id="panel-drag-button"]').first();
if (await handle.count()) {
  const box = await handle.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(60, box.y + box.height / 2, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(1000);
}
await page.screenshot({ path: `${out}03-triage-output.png` });

await browser.close();
console.log("screenshots written to", out);
