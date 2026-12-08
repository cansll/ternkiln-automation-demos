// Minimal in-memory stand-ins for the Google Apps Script services Code.gs uses
// (SpreadsheetApp, Charts, MailApp, ScriptApp, Logger), so the real Code.gs runs in Node.
// Formatting calls are accepted and ignored. MailApp never sends: it only records calls.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const colIndex = (letters) => letters.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function parseA1(a1) {
  const [start, end] = a1.split(":");
  const p = (s) => { const m = s.match(/^([A-Z]+)(\d*)$/); return { col: colIndex(m[1]), row: m[2] ? Number(m[2]) : null }; };
  const a = p(start), b = end ? p(end) : a;
  return { row: a.row ?? 1, col: a.col, rows: b.row ? b.row - (a.row ?? 1) + 1 : 1000, cols: b.col - a.col + 1 };
}

// Any formatting method returns the object itself so chains keep working.
const chainable = (target) => new Proxy(target, { get: (t, k) => (k in t ? t[k] : () => chainable(t)) });

class Range {
  constructor(sheet, row, col, rows, cols) { Object.assign(this, { sheet, row, col, rows, cols }); return chainable(this); }
  getValues() {
    const out = [];
    for (let r = 0; r < this.rows; r++) {
      const line = [];
      for (let c = 0; c < this.cols; c++) line.push(this.sheet.data[this.row - 1 + r]?.[this.col - 1 + c] ?? "");
      out.push(line);
    }
    return out;
  }
  getDisplayValues() { return this.getValues().map((r) => r.map((v) => String(v))); }
  setValues(values) {
    values.forEach((line, r) => line.forEach((v, c) => this.sheet.enter(this.row + r, this.col + c, v)));
    return this;
  }
  setValue(v) { this.sheet.enter(this.row, this.col, v); return this; }
  setFormula(f) { this.sheet.formulas[`${this.col},${this.row}`] = f; this.sheet.set(this.row, this.col, f); return this; }
}

class Sheet {
  constructor(name, data = []) { Object.assign(this, { name, data, formulas: {}, charts: [], colWidths: {}, rowHeights: {} }); return chainable(this); }
  // Pixel sizes Google Sheets uses for a new sheet; the script may change them per column/row.
  setColumnWidth(col, px) { this.colWidths[col] = px; return this; }
  setRowHeight(row, px) { this.rowHeights[row] = px; return this; }
  getColumnWidth(col) { return this.colWidths[col] ?? 100; }
  getRowHeight(row) { return this.rowHeights[row] ?? 21; }
  set(row, col, v) { while (this.data.length < row) this.data.push([]); this.data[row - 1][col - 1] = v; }
  // Google Sheets reads a string passed to setValue(s)/appendRow like typed input: a leading
  // apostrophe means "plain text" (the apostrophe itself is not stored), and a leading = starts
  // a formula (a leading + or - does too, unless the text is just a number).
  enter(row, col, v) {
    if (typeof v === "string" && v.startsWith("'")) return this.set(row, col, v.slice(1));
    if (typeof v === "string" && (v.startsWith("=") || (/^[+-]/.test(v) && !/^[+-]\d+(\.\d+)?$/.test(v)))) this.formulas[`${col},${row}`] = v;
    this.set(row, col, v);
  }
  getName() { return this.name; }
  getLastRow() { return this.data.length; }
  getDataRange() { return new Range(this, 1, 1, this.data.length, Math.max(0, ...this.data.map((r) => r.length))); }
  getRange(a, b, c, d) {
    if (typeof a === "string") { const p = parseA1(a); return new Range(this, p.row, p.col, p.rows, p.cols); }
    return new Range(this, a, b, c ?? 1, d ?? 1);
  }
  appendRow(values) { const row = this.data.length + 1; values.forEach((v, c) => this.enter(row, c + 1, v)); return this; }
  clear() { this.data = []; this.formulas = {}; return this; }
  clearContents() { this.data = []; return this; }
  getCharts() { return [...this.charts]; }
  removeChart(c) { this.charts = this.charts.filter((x) => x !== c); }
  insertChart(c) { this.charts.push(c); }
  newChart() {
    const spec = { options: {} };
    const b = chainable({
      setChartType: (t) => ((spec.type = t), b),
      addRange: (r) => ((spec.range = r), b),
      setOption: (k, v) => ((spec.options[k] = v), b),
      setPosition: (row, col, offsetX, offsetY) => ((spec.position = { row, col, offsetX, offsetY }), b),
      build: () => spec,
    });
    return b;
  }
  // Pixel box {x, y, w, h} of an inserted chart: anchor cell + offsets, size from the width/height
  // options. Without them Google uses its own default size (assumed 600 x 371 here).
  chartRect(spec) {
    const p = spec.position ?? { row: 1, col: 1, offsetX: 0, offsetY: 0 };
    let x = p.offsetX, y = p.offsetY;
    for (let c = 1; c < p.col; c++) x += this.getColumnWidth(c);
    for (let r = 1; r < p.row; r++) y += this.getRowHeight(r);
    return { x, y, w: spec.options.width ?? 600, h: spec.options.height ?? 371 };
  }
  // Pixel box of the smallest A1 range that holds every non-empty cell.
  usedRect() {
    let rows = 0, cols = 0;
    this.data.forEach((line, r) => (line ?? []).forEach((v, c) => { if (v !== "" && v !== undefined && v !== null) { rows = Math.max(rows, r + 1); cols = Math.max(cols, c + 1); } }));
    let w = 0, h = 0;
    for (let c = 1; c <= cols; c++) w += this.getColumnWidth(c);
    for (let r = 1; r <= rows; r++) h += this.getRowHeight(r);
    return { x: 0, y: 0, w, h, rows, cols };
  }
}

export function createGas(rawRows) {
  const sheets = new Map([["Raw", new Sheet("Raw", rawRows.map((r) => [...r]))]]);
  const spreadsheet = chainable({
    getSheetByName: (n) => sheets.get(n) ?? null,
    insertSheet: (n) => { const s = new Sheet(n); sheets.set(n, s); return s; },
    getSheets: () => [...sheets.values()],
  });
  const mail = [];
  const triggers = [];
  const logs = [];
  const builder = (handler) => {
    const spec = { handler };
    const b = { timeBased: () => b, onWeekDay: (d) => ((spec.weekday = d), b), atHour: (h) => ((spec.hour = h), b), create: () => { const t = { ...spec, getHandlerFunction: () => handler }; triggers.push(t); return t; } };
    return b;
  };
  const context = {
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, getUi: () => chainable({}) },
    Charts: { ChartType: { BAR: "BAR", LINE: "LINE", COLUMN: "COLUMN" } },
    MailApp: { sendEmail: (msg) => mail.push(msg) },
    ScriptApp: {
      WeekDay: { MONDAY: "MONDAY", TUESDAY: "TUESDAY", WEDNESDAY: "WEDNESDAY", THURSDAY: "THURSDAY", FRIDAY: "FRIDAY", SATURDAY: "SATURDAY", SUNDAY: "SUNDAY" },
      getProjectTriggers: () => [...triggers],
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: builder,
    },
    Logger: { log: (...a) => logs.push(a.join(" ")) },
  };
  vm.createContext(context);
  const source = readFileSync(new URL("../apps-script/Code.gs", import.meta.url), "utf8");
  vm.runInContext(source, context, { filename: "Code.gs" });
  // JSON round trip: values created inside the vm belong to another realm.
  const plain = (v) => JSON.parse(JSON.stringify(v));
  return { gas: context, sheets, mail, triggers, logs, plain };
}

export function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); rows.push(row); row = []; field = "";
    } else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// CSV files get opened in Excel, LibreOffice or Sheets, which run a cell starting with = + - or @
// as a formula. Text cells that start that way get a leading apostrophe; numbers stay numbers.
const csvText = (v) => (typeof v === "string" && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v ?? ""));

export function toCsv(rows) {
  return rows.map((r) => r.map((v) => { const s = csvText(v); return /[",\n]/.test(s) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(",")).join("\n") + "\n";
}
