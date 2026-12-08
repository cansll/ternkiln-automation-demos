// Runs the real apps-script/Code.gs in Node with in-memory Google services (scripts/gas-mock.mjs).
// Run: node --test tests/apps_script.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { createGas, parseCsv, toCsv } from "../scripts/gas-mock.mjs";

const root = new URL("..", import.meta.url).pathname;
const source = readFileSync(`${root}apps-script/Code.gs`, "utf8");
const rawText = readFileSync(`${root}data/orders_raw.csv`, "utf8");
const raw = () => parseCsv(rawText);

function pipeline(rows = raw()) {
  const g = createGas(rows);
  const stats = g.plain(g.gas.cleanOrders());
  return { ...g, stats, clean: g.sheets.get("Clean").data, exceptions: g.sheets.get("Exceptions").data };
}

test("static: Code.gs compiles, uses no network or Drive services, ships in dry-run mode", () => {
  new vm.Script(source, { filename: "Code.gs" }); // syntax check
  assert.doesNotMatch(source, /UrlFetchApp|DriveApp|GmailApp|PropertiesService\.getUserProperties/);
  assert.match(source, /DRY_RUN: true,/);
  const emails = source.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [];
  assert.ok(emails.length > 0 && emails.every((e) => /@example\.(com|org|net)$/.test(e)), `only example.com addresses: ${emails}`);
});

test("sample data: 80 raw rows with the documented problems", () => {
  assert.equal(raw().length - 1, 80);
});

test("reconciliation: every raw row lands in exactly one place (80 = 64 clean + 8 exceptions + 8 duplicates)", () => {
  const { stats, clean, exceptions } = pipeline();
  assert.deepEqual(stats, { raw: 80, clean: 64, exceptions: 8, duplicates: 8 });
  assert.equal(clean.length - 1 + exceptions.length - 1, 80);
  const rawRowsSeen = new Set(exceptions.slice(1).map((e) => e[0]));
  assert.equal(rawRowsSeen.size, exceptions.length - 1, "no raw row reported twice");
});

test("each deliberate problem gets the right reason", () => {
  const { exceptions } = pipeline();
  const reasons = Object.fromEntries(exceptions.slice(1).map((e) => [`${e[0]}`, e[2]]));
  const byId = (id) => exceptions.slice(1).filter((e) => e[1].trim().toUpperCase() === id).map((e) => e[2]);
  assert.deepEqual(byId("ORD-1006"), ["invalid_date"]);
  assert.deepEqual(byId("ORD-1013"), ["missing_price"]);
  assert.deepEqual(byId("ORD-1020"), ["invalid_quantity"]);
  assert.deepEqual(byId("ORD-1027"), ["unknown_category"]);
  assert.deepEqual(byId("ORD-1034"), ["invalid_price"]);
  assert.deepEqual(byId("ORD-1041"), ["invalid_date"]);
  assert.deepEqual(byId("ORD-1062"), ["unknown_status"]);
  assert.ok(Object.values(reasons).includes("missing_order_id"));
  assert.equal(Object.values(reasons).filter((r) => r.startsWith("duplicate_of_row_")).length, 8);
});

test("duplicates: first occurrence kept, re-typed ids (case/space) caught, result identical on every run", () => {
  const a = pipeline();
  const b = pipeline();
  assert.deepEqual(a.plain(a.clean), b.plain(b.clean));
  assert.deepEqual(a.plain(a.exceptions), b.plain(b.exceptions));
  const ids = a.clean.slice(1).map((r) => r[0]);
  assert.equal(new Set(ids).size, ids.length, "no duplicate ids left in Clean");
  for (const e of a.exceptions.slice(1).filter((e) => e[2].startsWith("duplicate_of_row_"))) {
    assert.ok(Number(e[2].split("_").pop()) < e[0], "the kept row comes before the duplicate");
  }
  assert.ok(a.exceptions.some((e) => e[1] === "ord-1009" && e[2].startsWith("duplicate_of_row_")));
});

test("clean rows are normalised: ISO dates, canonical labels, numbers, totals", () => {
  const { clean } = pipeline();
  const header = clean[0];
  for (const r of clean.slice(1)) {
    const row = Object.fromEntries(header.map((h, i) => [h, r[i]]));
    assert.match(row.order_id, /^ORD-\d{4}$/);
    assert.match(row.order_date, /^2026-(09|10|11)-\d{2}$/);
    assert.equal(row.month, row.order_date.slice(0, 7));
    assert.ok(["North", "South", "East", "West"].includes(row.region));
    assert.ok(["Electronics", "Home & Garden", "Office Supplies", "Sports"].includes(row.category));
    assert.ok(["Paid", "Refunded", "Cancelled"].includes(row.status));
    assert.ok(Number.isInteger(row.quantity) && row.quantity > 0);
    assert.equal(row.total, Math.round(row.quantity * row.unit_price * 100) / 100);
  }
  assert.ok(clean.some((r) => r[3] === "(no name)"), "blank customer kept with a placeholder");
});

test("parsers: dates and money formats", () => {
  const { gas } = createGas(raw());
  for (const [input, want] of [["2026-10-03", "2026-10-03"], ["2026/10/03", "2026-10-03"], ["03.10.2026", "2026-10-03"], ["Oct 3, 2026", "2026-10-03"], ["2026-02-30", ""], ["TBD", ""], ["", ""]]) {
    assert.equal(gas.parseDate_(input), want, input);
  }
  for (const [input, want] of [["$1,049.00", 1049], ["USD 41.00", 41], [" 89.50 ", 89.5], ["1249", 1249], ["", null]]) {
    assert.equal(gas.parseMoney_(input), want, input);
  }
  assert.ok(Number.isNaN(gas.parseMoney_("N/A")));
  assert.ok(Number.isNaN(gas.parseMoney_("1,2,3")));
});

test("missing column gives a clear error", () => {
  const rows = raw().map((r) => r.slice(0, 8)); // drop Status
  assert.throws(() => pipeline(rows), /Column "status" is missing in Raw/);
});

test("weekly report: DRY_RUN never calls MailApp and logs the report instead", () => {
  const g = pipeline();
  const r = g.plain(g.gas.sendWeeklyReport());
  assert.equal(r.sent, false);
  assert.equal(g.mail.length, 0);
  assert.equal(r.to, "reports@example.com");
  const log = g.sheets.get("Report log").data;
  assert.equal(log.length, 2);
  assert.match(log[1][3], /DRY RUN/);
  assert.match(r.html, /Weekly sales report/);
});

test("weekly report: with DRY_RUN off it calls MailApp once (mock, nothing leaves the machine)", () => {
  const g = pipeline();
  g.gas.CONFIG.DRY_RUN = false;
  const r = g.plain(g.gas.sendWeeklyReport());
  assert.equal(r.sent, true);
  assert.equal(g.mail.length, 1);
  assert.equal(g.mail[0].to, "reports@example.com");
  assert.match(g.mail[0].htmlBody, /Paid revenue/);
});

test("trigger: installing twice leaves one Monday 08:00 trigger", () => {
  const g = pipeline();
  g.gas.installWeeklyTrigger();
  g.gas.installWeeklyTrigger();
  assert.equal(g.triggers.length, 1);
  assert.deepEqual([g.triggers[0].handler, g.triggers[0].weekday, g.triggers[0].hour], ["sendWeeklyReport", "MONDAY", 8]);
});

test("summary sheet: formulas written, script totals match the paid rows", () => {
  const g = pipeline();
  g.gas.buildSummary();
  const formulas = Object.values(g.sheets.get("Summary").formulas);
  assert.ok(formulas.length >= 30);
  assert.ok(formulas.every((f) => f.startsWith("=")));
  const s = g.plain(g.gas.summarize_(g.clean));
  const paid = g.clean.slice(1).filter((r) => r[10] === "Paid");
  assert.equal(s.paidOrders, paid.length);
  assert.equal(s.paidRevenue, Math.round(paid.reduce((a, r) => a + r[9], 0) * 100) / 100);
  assert.equal(Math.round(s.byCategory.reduce((a, c) => a + c.revenue, 0) * 100) / 100, s.paidRevenue);
  assert.equal(g.sheets.get("Summary").charts.length, 2);
});

// ---- security checks ----

const FORMULA_START = /^[=+\-@\t\r]/;
const HOSTILE = ['=IMPORTXML("http://198.51.100.7/x","//a")', "+SUM(1,1)", "-2+3", "@SUM(1,1)", '=HYPERLINK("http://198.51.100.7","refund")'];
// Raw header: Order ID, Order Date, Customer, Region, Category, Product, Qty, Unit Price, Status
function hostileRows() {
  const rows = raw();
  HOSTILE.forEach((h, i) => rows.push([`ORD-90${i}0`, "2026-10-05", h, "North", "Sports", h, "2", "$10.00", "Paid"]));
  rows.push([HOSTILE[0], "2026-10-05", "Sample Buyer", "North", "Sports", "Ball", "2", "$10.00", "Paid"]); // bad id -> Exceptions
  rows.push(["-15", "not a date", HOSTILE[1], "North", "Sports", "Ball", "2", "$10.00", "Paid"]);
  return rows;
}

test("summary sheet: the two charts have a fixed size and cover neither each other nor the table", () => {
  const g = pipeline();
  g.gas.buildSummary();
  const sheet = g.sheets.get("Summary");
  const charts = sheet.getCharts();
  assert.equal(charts.length, 2);
  for (const c of charts) {
    assert.ok(Number.isInteger(c.options.width) && Number.isInteger(c.options.height), "width and height set explicitly");
    assert.ok(c.position, "position set");
  }
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const [a, b] = charts.map((c) => sheet.chartRect(c));
  const table = sheet.usedRect();
  assert.deepEqual([table.rows, table.cols], [20, 7], "Summary table is A1:G20");
  assert.ok(!overlap(a, b), `charts overlap: ${JSON.stringify([a, b])}`);
  assert.ok(!overlap(a, table) && !overlap(b, table), `a chart covers the table: ${JSON.stringify([a, b, table])}`);
});

test("security: the mock treats strings like Google Sheets does (= starts a formula, ' means text)", () => {
  const g = createGas(raw());
  const sheet = g.sheets.get("Raw");
  sheet.getRange(200, 1, 1, 3).setValues([["=1+1", "'=1+1", "-5"]]);
  assert.deepEqual(Object.values(sheet.formulas), ["=1+1"]);
  assert.deepEqual(sheet.data[199], ["=1+1", "=1+1", "-5"]);
});

test("security: text from Raw that looks like a formula is written to Clean and Exceptions as plain text", () => {
  const g = pipeline(hostileRows());
  for (const name of ["Clean", "Exceptions"]) {
    assert.deepEqual(g.sheets.get(name).formulas, {}, `${name} must contain no formula`);
  }
  const added = g.clean.filter((r) => /^ORD-90\d0$/.test(r[0]));
  assert.equal(added.length, HOSTILE.length, "the orders themselves are still accepted");
  added.forEach((r, i) => assert.equal(r[6], HOSTILE[i], "product text is kept as it was typed"));
  assert.ok(g.exceptions.some((e) => e[1] === HOSTILE[0] && e[2] === "invalid_order_id"));
  assert.ok(g.exceptions.some((e) => e[1] === "-15"));
  // the weekly report still builds from that sheet and escapes the text
  const r = g.plain(g.gas.sendWeeklyReport());
  assert.doesNotMatch(r.html, /<a |<script/i);
  assert.deepEqual(g.sheets.get("Report log").formulas, {});
});

test("security: only text is changed; numbers, dates and ordinary text pass through", () => {
  const { gas } = createGas(raw());
  for (const v of [-15, 0, 12.5, true, null, "", "Paid", "Home & Garden", "a=b", "x-1", "ORD-1001"]) assert.equal(gas.safeText_(v), v);
  const d = new Date(0);
  assert.equal(gas.safeText_(d), d);
  for (const v of ["=1+1", "+1", "-1", "@a", "\t=1", "\r=1"]) assert.equal(gas.safeText_(v), "'" + v);
  const g = pipeline();
  const header = g.clean[0];
  for (const r of g.clean.slice(1)) for (const k of ["quantity", "unit_price", "total"]) assert.equal(typeof r[header.indexOf(k)], "number", k);
});

test("security: the CSV export has no cell that a spreadsheet would run as a formula", () => {
  const g = pipeline(hostileRows());
  for (const name of ["Clean", "Exceptions"]) {
    const cells = parseCsv(toCsv(g.sheets.get(name).data)).flat();
    assert.ok(cells.length > 20);
    for (const c of cells) assert.doesNotMatch(c, FORMULA_START, `${name}: ${c}`);
  }
  assert.equal(toCsv([[-15, 12.5, "x"]]), "-15,12.5,x\n", "numbers are written as numbers");
});
