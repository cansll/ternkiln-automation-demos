/**
 * DEMO: sales sheet cleanup, formula summary and weekly report email (sample data).
 *
 * Sheets used: Raw (pasted or imported orders) -> Clean + Exceptions -> Summary.
 * Menu "Sales demo" appears when the spreadsheet opens.
 *
 * Email safety: DRY_RUN is true by default, so sendWeeklyReport() never sends anything;
 * it writes the report to the "Report log" sheet instead. The recipient below is a
 * reserved example.com address. Set your own recipient and DRY_RUN = false to go live.
 */
var CONFIG = {
  RAW_SHEET: 'Raw',
  CLEAN_SHEET: 'Clean',
  EXCEPTIONS_SHEET: 'Exceptions',
  SUMMARY_SHEET: 'Summary',
  REPORT_LOG_SHEET: 'Report log',
  REPORT_RECIPIENTS: ['reports@example.com'],
  DRY_RUN: true,
  REPORT_WEEKDAY: 'MONDAY',
  REPORT_HOUR: 8,
};

var CLEAN_HEADER = ['order_id', 'order_date', 'month', 'customer', 'region', 'category', 'product', 'quantity', 'unit_price', 'total', 'status'];
var EXCEPTION_HEADER = ['raw_row', 'order_id', 'reason', 'raw_values'];
var CATEGORY_MAP = {
  'electronics': 'Electronics', 'electronic': 'Electronics', 'elec': 'Electronics',
  'home & garden': 'Home & Garden', 'home and garden': 'Home & Garden', 'home/garden': 'Home & Garden', 'home-garden': 'Home & Garden',
  'office supplies': 'Office Supplies', 'office': 'Office Supplies', 'office-supplies': 'Office Supplies',
  'sports': 'Sports', 'sport': 'Sports', 'sports & outdoors': 'Sports',
};
var REGION_MAP = { n: 'North', north: 'North', s: 'South', south: 'South', e: 'East', east: 'East', w: 'West', west: 'West' };
var STATUS_MAP = { paid: 'Paid', refunded: 'Refunded', cancelled: 'Cancelled', canceled: 'Cancelled' };
var CATEGORIES = ['Electronics', 'Home & Garden', 'Office Supplies', 'Sports'];
var REGIONS = ['North', 'South', 'East', 'West'];
// Summary chart layout: the table ends in column G (7); charts are WIDTH x HEIGHT pixels.
var SUMMARY_CHART = { TABLE_LAST_COL: 7, FIRST_ROW: 3, WIDTH: 480, HEIGHT: 300, ROW_PX: 21, GAP_ROWS: 1 };
var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/* ---------- menu and entry points ---------- */

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Sales demo')
    .addItem('1. Clean orders', 'cleanOrders')
    .addItem('2. Build summary', 'buildSummary')
    .addItem('3. Preview weekly report', 'sendWeeklyReport')
    .addSeparator()
    .addItem('Install weekly trigger', 'installWeeklyTrigger')
    .addToUi();
}

/** Reads Raw, writes Clean and Exceptions. Returns row counts. */
function cleanOrders() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var raw = ss.getSheetByName(CONFIG.RAW_SHEET);
  if (!raw) throw new Error('Sheet "' + CONFIG.RAW_SHEET + '" not found. Import your orders into a sheet named Raw.');
  var result = cleanRows_(raw.getDataRange().getDisplayValues());
  writeTable_(ss, CONFIG.CLEAN_SHEET, [CLEAN_HEADER].concat(result.clean), ['B:C']);
  writeTable_(ss, CONFIG.EXCEPTIONS_SHEET, [EXCEPTION_HEADER].concat(result.exceptions), []);
  return result.stats;
}

/** Writes the formula summary (and charts) to the Summary sheet. */
function buildSummary() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONFIG.SUMMARY_SHEET) || ss.insertSheet(CONFIG.SUMMARY_SHEET);
  sheet.clear();
  sheet.getCharts().forEach(function (c) { sheet.removeChart(c); });
  var cells = summaryCells_();
  Object.keys(cells).forEach(function (a1) {
    var v = cells[a1];
    if (typeof v === 'string' && v.charAt(0) === '=') sheet.getRange(a1).setFormula(v);
    else sheet.getRange(a1).setValue(v);
  });
  sheet.getRange('A1').setFontWeight('bold').setFontSize(14);
  sheet.getRange('A3:A12').setFontWeight('bold');
  sheet.getRange('D3:G3').setFontWeight('bold');
  sheet.getRange('D10:G10').setFontWeight('bold');
  sheet.getRange('D17:F17').setFontWeight('bold');
  sheet.getRange('B3').setNumberFormat('$#,##0.00');
  sheet.getRange('B5:B6').setNumberFormat('$#,##0.00');
  sheet.getRange('E4:E7').setNumberFormat('$#,##0.00');
  sheet.getRange('E11:E14').setNumberFormat('$#,##0.00');
  sheet.getRange('E18:E20').setNumberFormat('$#,##0.00');
  sheet.getRange('G4:G7').setNumberFormat('0.0%');
  sheet.getRange('G11:G14').setNumberFormat('0.0%');
  // Charts sit to the right of the table (A1:G20), one empty column apart, stacked with a gap.
  // Rows are 21 px high by default, so the second chart starts below the first one's last row.
  var col = SUMMARY_CHART.TABLE_LAST_COL + 2;
  var secondRow = SUMMARY_CHART.FIRST_ROW + Math.ceil(SUMMARY_CHART.HEIGHT / SUMMARY_CHART.ROW_PX) + SUMMARY_CHART.GAP_ROWS;
  sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.BAR).addRange(sheet.getRange('D3:E7'))
    .setPosition(SUMMARY_CHART.FIRST_ROW, col, 0, 0).setOption('width', SUMMARY_CHART.WIDTH).setOption('height', SUMMARY_CHART.HEIGHT)
    .setOption('title', 'Paid revenue by category').build());
  sheet.insertChart(sheet.newChart().setChartType(Charts.ChartType.LINE).addRange(sheet.getRange('D17:E20'))
    .setPosition(secondRow, col, 0, 0).setOption('width', SUMMARY_CHART.WIDTH).setOption('height', SUMMARY_CHART.HEIGHT)
    .setOption('title', 'Paid revenue by month').build());
}

/** Weekly report. DRY_RUN (default) only logs; it never calls MailApp. */
function sendWeeklyReport() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var clean = ss.getSheetByName(CONFIG.CLEAN_SHEET);
  if (!clean) throw new Error('Run "Clean orders" first.');
  var summary = summarize_(clean.getDataRange().getValues());
  var subject = 'Weekly sales report: ' + summary.period;
  var html = reportHtml_(summary);
  var to = CONFIG.REPORT_RECIPIENTS.join(',');
  var log = ss.getSheetByName(CONFIG.REPORT_LOG_SHEET) || ss.insertSheet(CONFIG.REPORT_LOG_SHEET);
  if (log.getLastRow() === 0) log.appendRow(['logged_at', 'to', 'subject', 'result', 'html']);
  if (CONFIG.DRY_RUN) {
    log.appendRow([new Date(), to, subject, 'DRY RUN: not sent', html].map(safeText_));
    return { sent: false, to: to, subject: subject, html: html, summary: summary };
  }
  MailApp.sendEmail({ to: to, subject: subject, htmlBody: html });
  log.appendRow([new Date(), to, subject, 'sent', ''].map(safeText_));
  return { sent: true, to: to, subject: subject, html: html, summary: summary };
}

/** One time-driven trigger for sendWeeklyReport (replaces an existing one). */
function installWeeklyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'sendWeeklyReport') ScriptApp.deleteTrigger(t);
  });
  return ScriptApp.newTrigger('sendWeeklyReport').timeBased()
    .onWeekDay(ScriptApp.WeekDay[CONFIG.REPORT_WEEKDAY]).atHour(CONFIG.REPORT_HOUR).create();
}

/* ---------- pure logic (no Google services; tested in Node) ---------- */

function clean_(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(); }

function pad2_(n) { return (n < 10 ? '0' : '') + n; }

/** Accepts 2026-10-03, 2026/10/03, 03.10.2026, Oct 3, 2026. Returns ISO date or ''. */
function parseDate_(value) {
  var s = clean_(value), m, y, mo, d;
  if ((m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/)) && MONTHS[m[1].toLowerCase()]) { mo = MONTHS[m[1].toLowerCase()]; d = +m[2]; y = +m[3]; }
  else return '';
  var dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
  return y + '-' + pad2_(mo) + '-' + pad2_(d);
}

/** "$1,249.00", "USD 41", " 89.50 ", "1249" -> number; '' -> null; anything else -> NaN. */
function parseMoney_(value) {
  var s = clean_(value).replace(/^usd\s*/i, '').replace(/^\$\s*/, '').replace(/\s/g, '');
  if (s === '') return null;
  if (!/^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s)) return NaN;
  return Number(s.replace(/,/g, ''));
}

function lookup_(map, value) { return map[clean_(value).toLowerCase().replace(/\.$/, '')] || ''; }

/**
 * rows: 2D array with the header in row 0 (Order ID, Order Date, Customer, Region, Category,
 * Product, Qty, Unit Price, Status). Returns { clean, exceptions, stats }.
 * Every raw row ends up in exactly one of clean / exceptions (duplicates are exceptions).
 */
function cleanRows_(rows) {
  var header = rows[0].map(function (h) { return clean_(h).toLowerCase(); });
  var col = function (name) {
    var i = header.indexOf(name);
    if (i < 0) throw new Error('Column "' + name + '" is missing in Raw.');
    return i;
  };
  var c = { id: col('order id'), date: col('order date'), customer: col('customer'), region: col('region'), category: col('category'), product: col('product'), qty: col('qty'), price: col('unit price'), status: col('status') };
  var clean = [], exceptions = [], seen = {}, rawCount = 0;
  for (var r = 1; r < rows.length; r++) {
    var row = rows[r];
    if (row.every(function (v) { return clean_(v) === ''; })) continue; // fully empty line
    rawCount++;
    var id = clean_(row[c.id]).toUpperCase();
    var date = parseDate_(row[c.date]);
    var region = lookup_(REGION_MAP, row[c.region]);
    var category = lookup_(CATEGORY_MAP, row[c.category]);
    var status = lookup_(STATUS_MAP, row[c.status]);
    var qty = Number(clean_(row[c.qty]));
    var price = parseMoney_(row[c.price]);
    var reasons = [];
    if (!/^ORD-\d{4}$/.test(id)) reasons.push(id ? 'invalid_order_id' : 'missing_order_id');
    if (!date) reasons.push('invalid_date');
    if (!region) reasons.push('unknown_region');
    if (!category) reasons.push('unknown_category');
    if (!status) reasons.push('unknown_status');
    if (clean_(row[c.qty]) === '' || !isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) reasons.push('invalid_quantity');
    if (price === null) reasons.push('missing_price');
    else if (isNaN(price) || price < 0) reasons.push('invalid_price');
    if (!reasons.length && seen[id]) reasons.push('duplicate_of_row_' + seen[id]);
    if (reasons.length) {
      exceptions.push([r + 1, clean_(row[c.id]), reasons.join(', '), row.map(clean_).join(' | ')]);
      continue;
    }
    seen[id] = r + 1;
    clean.push([id, date, date.slice(0, 7), clean_(row[c.customer]) ? titleCase_(clean_(row[c.customer])) : '(no name)', region, category,
      clean_(row[c.product]), qty, price, Math.round(qty * price * 100) / 100, status]);
  }
  var duplicates = exceptions.filter(function (e) { return e[2].indexOf('duplicate_of_row_') === 0; }).length;
  return { clean: clean, exceptions: exceptions, stats: { raw: rawCount, clean: clean.length, exceptions: exceptions.length - duplicates, duplicates: duplicates } };
}

function titleCase_(s) {
  return s.toLowerCase().replace(/\b([a-z])/g, function (m) { return m.toUpperCase(); });
}

/** Cell -> value or formula for the Summary sheet. Same formulas go into the Excel version. */
function summaryCells_() {
  var cells = {
    A1: 'Sales summary (sample data)',
    A3: 'Paid revenue', B3: '=SUMIFS(Clean!J:J,Clean!K:K,"Paid")',
    A4: 'Paid orders', B4: '=COUNTIFS(Clean!K:K,"Paid")',
    A5: 'Average paid order', B5: '=IF(B4=0,0,B3/B4)',
    A6: 'Refunded amount', B6: '=SUMIFS(Clean!J:J,Clean!K:K,"Refunded")',
    A7: 'Cancelled orders', B7: '=COUNTIFS(Clean!K:K,"Cancelled")',
    A9: 'Raw rows', B9: '=SUMPRODUCT(--(LEN(Raw!A2:A2000&Raw!B2:B2000&Raw!C2:C2000&Raw!D2:D2000&Raw!E2:E2000&Raw!F2:F2000&Raw!G2:G2000&Raw!H2:H2000&Raw!I2:I2000)>0))',
    A10: 'Clean rows', B10: '=COUNTA(Clean!A2:A2000)',
    A11: 'Exceptions and duplicates', B11: '=COUNTA(Exceptions!A2:A2000)',
    A12: 'Reconciliation', B12: '=IF(B9=B10+B11,"OK","MISMATCH")',
    D3: 'Category', E3: 'Paid revenue', F3: 'Paid orders', G3: 'Share',
    D10: 'Region', E10: 'Paid revenue', F10: 'Paid orders', G10: 'Share',
    D17: 'Month', E17: 'Paid revenue', F17: 'Paid orders',
  };
  CATEGORIES.forEach(function (name, i) {
    var r = 4 + i;
    cells['D' + r] = name;
    cells['E' + r] = '=SUMIFS(Clean!$J:$J,Clean!$F:$F,$D' + r + ',Clean!$K:$K,"Paid")';
    cells['F' + r] = '=COUNTIFS(Clean!$F:$F,$D' + r + ',Clean!$K:$K,"Paid")';
    cells['G' + r] = '=IF($B$3=0,0,E' + r + '/$B$3)';
  });
  REGIONS.forEach(function (name, i) {
    var r = 11 + i;
    cells['D' + r] = name;
    cells['E' + r] = '=SUMIFS(Clean!$J:$J,Clean!$E:$E,$D' + r + ',Clean!$K:$K,"Paid")';
    cells['F' + r] = '=COUNTIFS(Clean!$E:$E,$D' + r + ',Clean!$K:$K,"Paid")';
    cells['G' + r] = '=IF($B$3=0,0,E' + r + '/$B$3)';
  });
  ['2026-09', '2026-10', '2026-11'].forEach(function (month, i) {
    var r = 18 + i;
    cells['D' + r] = month;
    cells['E' + r] = '=SUMIFS(Clean!$J:$J,Clean!$C:$C,$D' + r + ',Clean!$K:$K,"Paid")';
    cells['F' + r] = '=COUNTIFS(Clean!$C:$C,$D' + r + ',Clean!$K:$K,"Paid")';
  });
  return cells;
}

/** Totals computed in script (used by the email; the sheet uses formulas). */
function summarize_(values) {
  var rows = values.slice(1).filter(function (r) { return clean_(r[0]) !== ''; });
  var paid = rows.filter(function (r) { return r[10] === 'Paid'; });
  var sum = function (list) { return Math.round(list.reduce(function (a, r) { return a + Number(r[9]); }, 0) * 100) / 100; };
  var group = function (idx, keys) {
    return keys.map(function (k) {
      var list = paid.filter(function (r) { return r[idx] === k; });
      return { name: k, revenue: sum(list), orders: list.length };
    });
  };
  var customers = {};
  paid.forEach(function (r) {
    var c = customers[r[3]] || (customers[r[3]] = { name: r[3], revenue: 0, orders: 0 });
    c.revenue = Math.round((c.revenue + Number(r[9])) * 100) / 100;
    c.orders++;
  });
  var dates = rows.map(function (r) { return String(r[1]); }).sort();
  var revenue = sum(paid);
  return {
    period: dates.length ? dates[0] + ' to ' + dates[dates.length - 1] : 'no data',
    paidRevenue: revenue,
    paidOrders: paid.length,
    averageOrder: paid.length ? Math.round(revenue / paid.length * 100) / 100 : 0,
    refunded: sum(rows.filter(function (r) { return r[10] === 'Refunded'; })),
    cancelled: rows.filter(function (r) { return r[10] === 'Cancelled'; }).length,
    byCategory: group(5, CATEGORIES),
    byRegion: group(4, REGIONS),
    byMonth: group(2, ['2026-09', '2026-10', '2026-11']),
    topCustomers: Object.keys(customers).map(function (k) { return customers[k]; })
      .sort(function (a, b) { return b.revenue - a.revenue || (a.name < b.name ? -1 : 1); }).slice(0, 3),
  };
}

function money_(n) {
  var parts = Number(n).toFixed(2).split('.');
  return '$' + parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + parts[1];
}

function esc_(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

function reportHtml_(s) {
  var td = 'padding:6px 10px;border-bottom:1px solid #e5e7eb;';
  var table = function (title, rows) {
    return '<h3 style="margin:24px 0 8px;font-size:15px;color:#111827;">' + esc_(title) + '</h3>' +
      '<table style="border-collapse:collapse;width:100%;font-size:14px;">' +
      '<tr style="text-align:left;color:#6b7280;"><th style="' + td + '">Name</th><th style="' + td + 'text-align:right;">Paid revenue</th><th style="' + td + 'text-align:right;">Orders</th></tr>' +
      rows.map(function (r) {
        return '<tr><td style="' + td + '">' + esc_(r.name) + '</td><td style="' + td + 'text-align:right;">' + money_(r.revenue) + '</td><td style="' + td + 'text-align:right;">' + (r.orders === undefined ? '' : r.orders) + '</td></tr>';
      }).join('') + '</table>';
  };
  var kpi = function (label, value) {
    return '<td style="padding:12px;background:#f3f4f6;border-radius:6px;width:25%;"><div style="font-size:12px;color:#6b7280;">' + label + '</div><div style="font-size:20px;font-weight:bold;color:#111827;">' + value + '</div></td>';
  };
  return '<div style="font-family:Arial,Helvetica,sans-serif;max-width:640px;margin:0 auto;color:#111827;">' +
    '<p style="font-size:12px;color:#b45309;margin:0 0 8px;">SAMPLE DATA: demo report</p>' +
    '<h2 style="margin:0 0 4px;font-size:20px;">Weekly sales report</h2>' +
    '<p style="margin:0 0 16px;color:#6b7280;font-size:13px;">Orders from ' + esc_(s.period) + '</p>' +
    '<table style="border-collapse:separate;border-spacing:8px;width:100%;"><tr>' +
    kpi('Paid revenue', money_(s.paidRevenue)) + kpi('Paid orders', s.paidOrders) + kpi('Average order', money_(s.averageOrder)) + kpi('Refunded', money_(s.refunded)) +
    '</tr></table>' +
    table('By category', s.byCategory) + table('By region', s.byRegion) + table('By month', s.byMonth) +
    table('Top customers', s.topCustomers) +
    '<p style="margin-top:24px;font-size:12px;color:#6b7280;">Built from the Clean sheet. Cancelled orders: ' + s.cancelled + '.</p></div>';
}

/* ---------- sheet helpers ---------- */

/**
 * Google Sheets reads a string written with setValues() or appendRow() like typed input, so text
 * from the Raw sheet such as =IMPORTXML(...) would become a live formula. A leading apostrophe
 * tells Sheets (and Excel) "this cell is text"; it is not shown in the cell. Only strings are
 * touched: numbers, including negative amounts, and dates pass through unchanged.
 */
function safeText_(v) {
  return typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

function writeTable_(ss, name, table, textColumns) {
  var sheet = ss.getSheetByName(name) || ss.insertSheet(name);
  sheet.clearContents();
  textColumns.forEach(function (a1) { sheet.getRange(a1).setNumberFormat('@'); }); // keep ISO dates as text
  var safe = table.map(function (row) { return row.map(safeText_); });
  if (safe.length) sheet.getRange(1, 1, safe.length, safe[0].length).setValues(safe);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, table[0].length).setFontWeight('bold');
}
