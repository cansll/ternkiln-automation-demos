// Runs the real apps-script/Code.gs in Node against data/orders_raw.csv (sample data):
// cleanOrders -> buildSummary -> sendWeeklyReport (DRY_RUN) -> installWeeklyTrigger.
// Writes output/orders_clean.csv, output/exceptions.csv, output/summary_cells.json,
// output/summary.json and output/weekly_report.html. Run: node scripts/run_pipeline.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createGas, parseCsv, toCsv } from "./gas-mock.mjs";

const root = new URL("..", import.meta.url).pathname;
const raw = parseCsv(readFileSync(`${root}data/orders_raw.csv`, "utf8"));
const { gas, sheets, mail, triggers, plain } = createGas(raw);

const stats = plain(gas.cleanOrders());
gas.buildSummary();
const report = plain(gas.sendWeeklyReport());
gas.installWeeklyTrigger();

mkdirSync(`${root}output`, { recursive: true });
writeFileSync(`${root}output/orders_clean.csv`, toCsv(sheets.get("Clean").data));
writeFileSync(`${root}output/exceptions.csv`, toCsv(sheets.get("Exceptions").data));
writeFileSync(`${root}output/summary_cells.json`, JSON.stringify(plain(gas.summaryCells_()), null, 1) + "\n");
writeFileSync(`${root}output/summary.json`, JSON.stringify({ stats, ...report.summary }, null, 1) + "\n");
writeFileSync(`${root}output/weekly_report.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${report.subject}</title></head><body style="margin:0;padding:32px;background:#ffffff;">${report.html}</body></html>\n`);

console.log(JSON.stringify({
  stats,
  email: { dry_run: !report.sent, to: report.to, subject: report.subject, mail_calls: mail.length },
  trigger: triggers.map((t) => `${t.handler} ${t.weekday} ${t.hour}:00`),
  charts: sheets.get("Summary").charts.map((c) => c.options.title),
}, null, 1));
