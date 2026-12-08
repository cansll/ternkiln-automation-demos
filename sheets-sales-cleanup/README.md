# DEMO: messy sales sheet → clean table, formula dashboard, weekly report (sample data)

> **Demo project.** 80 synthetic orders with deliberate mistakes. No real customers. The report email ships in dry-run mode with a reserved `example.com` recipient, so nothing is ever sent unless you change two settings in your own copy.

The same rules run in **Google Sheets** (Apps Script) and produce the **Excel** version, so both give identical results.

![Dashboard](screenshots/01-dashboard.png)

## What it fixes

| Problem in the raw sheet | Rule |
|---|---|
| Dates in four formats (`2026-10-03`, `2026/10/03`, `03.10.2026`, `Oct 3, 2026`), plus `TBD` and `2026-02-30` | parsed to ISO `YYYY-MM-DD`; impossible dates go to Exceptions |
| Money as `$1,049.00`, `USD 41.00`, ` 89.50 `, `1249`, blank, `-15.00` | parsed to numbers; blank → `missing_price`, negative or unreadable → `invalid_price` |
| Quantities `3`, `3.0`, ` 3 `, `two` | whole numbers > 0, otherwise `invalid_quantity` |
| Categories `home and garden`, `HOME/GARDEN`, `Elec.`, `sport`, ... | mapped to 4 canonical names; unknown → `unknown_category` |
| Regions `n`, ` NORTH`, `west ` / statuses `paid`, `PAID`, `canceled` | canonical labels; unknown status → `unknown_status` |
| Customer names in capitals or with extra spaces, one blank | tidied; blank kept as `(no name)` |
| 8 duplicate orders, 3 of them with the id re-typed (`ord-1009 `) | first occurrence kept, later copies listed as `duplicate_of_row_N` |
| Missing order id | `missing_order_id` |
| Text that starts with `=`, `+`, `-` or `@` (a spreadsheet would run it as a formula) | written as plain text in Clean, Exceptions, the CSV files and the Excel file; numbers stay numbers |

Result: **80 raw rows = 64 clean + 8 exceptions + 8 duplicates.** Nothing is dropped silently; the Summary sheet checks this with a formula (`Reconciliation: OK`).

![Raw vs clean](screenshots/02-raw-vs-clean.png)

## Files

```
data/orders_raw.csv              BEFORE: 80 raw rows (sample data)
output/orders_clean.csv          AFTER: 64 clean rows
output/exceptions.csv            16 rows with the reason for each
output/sales_report.xlsx         AFTER (Excel): Dashboard, Summary (formulas), Clean, Exceptions, Raw
output/weekly_report.html        the weekly email body, from a dry run
apps-script/Code.gs              Google Sheets automation (clean, summary, report, trigger)
apps-script/appsscript.json      manifest with the minimum permission scopes
scripts/make_sample_data.py      regenerates the raw sample (fixed seed)
scripts/run_pipeline.mjs         runs Code.gs in Node (in-memory Google services) → output/
scripts/build_workbook.py        builds sales_report.xlsx with the same formulas as the Apps Script
scripts/screenshots.py           gallery screenshots from the real outputs
tests/                           Node and Python tests
SECURITY.md                      security review, setup duties, remaining risk
CHANGELOG.md                     version history
test-output/                     output of the last test run
```

## Google Sheets setup (about 10 minutes)

1. Create a Google Sheet. *File → Import → Upload* `data/orders_raw.csv`, choose *Insert new sheet(s)* and set **Convert text to numbers, dates, and formulas: No** (the script must see the raw text). Rename the new tab to `Raw`.
2. *Extensions → Apps Script*. Replace `Code.gs` with [apps-script/Code.gs](apps-script/Code.gs). In *Project Settings* tick *Show "appsscript.json"* and paste [apps-script/appsscript.json](apps-script/appsscript.json). Save.
3. Reload the sheet. A **Sales demo** menu appears. Run *1. Clean orders*, then *2. Build summary* (the two charts go to the right of the table), then *3. Preview weekly report*. With `DRY_RUN: true` the report goes to the `Report log` sheet, not to anyone's inbox.
   The first time, Google asks for permission and may show **Google hasn't verified this app**. That is expected: the script is your own copy, not a published app. Click *Advanced*, then *Go to* followed by your project's name and *(unsafe)*, review the permissions it asks for (what each one is for: **Permissions** below) and allow.
4. Optional, scheduled email: in `CONFIG` set `REPORT_RECIPIENTS` to your own address and `DRY_RUN: false`, then run *Install weekly trigger* (Monday 08:00 in the script's time zone; running it again replaces the old trigger).

**Permissions** (from `appsscript.json`): `spreadsheets.currentonly` (only this spreadsheet), `script.container.ui` (the menu), `script.scriptapp` (the weekly trigger), `script.send_mail` (send email as you, used only when `DRY_RUN` is false). No Drive, Gmail-reading or external web access. Daily email quotas of your Google account apply.

**Untrusted cells.** Orders often come from a web shop export, so a customer or product field can hold text such as `=IMPORTXML(...)`. The script writes every text cell that starts with `=`, `+`, `-` or `@` with a leading apostrophe, which Sheets and Excel read as "this is text"; the cell shows the original text and no formula runs. Keep the import setting from step 1 (*Convert text to numbers, dates, and formulas: No*), otherwise Sheets evaluates such text in the Raw tab before the script sees it. More in [SECURITY.md](SECURITY.md).

## Excel version

Open `output/sales_report.xlsx`. The Dashboard and Summary are formulas over the Clean sheet (`SUMIFS`, `COUNTIFS`, `SUMPRODUCT`), so they update when you edit or paste new clean rows. To rebuild everything from the raw CSV:

```bash
node scripts/run_pipeline.mjs        # Node 20+ (tested on 20 and 22), no packages needed
python3 scripts/build_workbook.py    # needs: pip install openpyxl
```

## Tests

| Command | What it checks | Result |
|---|---|---|
| `node --test tests/apps_script.test.mjs` | Code.gs compiles and has no network/Drive calls; ships with `DRY_RUN: true` and only example.com addresses; row count reconciliation; the right reason for every deliberate problem; duplicates deterministic (first kept, re-typed ids caught, identical on every run); normalised values and totals; date/money parsers; missing column error; dry run never calls MailApp; live mode calls the mail mock once; trigger installed once; the two Summary charts have a fixed size and cover neither each other nor the table. Security: formula-looking text from Raw is written to Clean and Exceptions as plain text, numbers and dates pass through unchanged, the CSV export has no cell a spreadsheet would run | 17/17 pass, [test-output/apps-script-tests.txt](test-output/apps-script-tests.txt) |
| `python3 -m unittest -v tests/test_workbook.py` | Recalculates the workbook in LibreOffice (headless), then: no formula errors and every formula has a value, counts 80 = 64 + 16 and `OK`, every Summary total equals the script's own totals, shares add up to 100 %, 3 dashboard charts; text that looks like a formula stays text in the Excel file, also after recalculation | 7/7 pass, [test-output/workbook-tests.txt](test-output/workbook-tests.txt) |

The Node tests use small in-memory stand-ins for SpreadsheetApp, MailApp and ScriptApp ([scripts/gas-mock.mjs](scripts/gas-mock.mjs)). The stand-in treats a string like Google Sheets does (a leading `=` starts a formula, a leading apostrophe means text), so the formula checks are meaningful. They prove the logic, not Google's servers: the steps in "Google Sheets setup" are the live check.

## Limits

This sample does not include:

- A run on Google's servers. The Apps Script is tested with in-memory stand-ins and the Excel file in LibreOffice. Run "Google Sheets setup" once on a copy before you rely on the trigger or the email. As a test, in a copy of `data/orders_raw.csv` repeat the first order row with a new id (`ORD-9999`) and the product `=1+1`, and import that copy in step 1. After *1. Clean orders*, the Clean sheet must show the text `=1+1` for that order, not `2`.
- Google Drive or Google Forms automation. It cleans one spreadsheet, builds the summary and sends one weekly email; it has no Drive permission by design.
- Other column layouts out of the box. The Raw sheet needs the sample's column names, and categories, regions and statuses come from fixed lists in `Code.gs` (`CATEGORY_MAP`, `REGION_MAP`, `STATUS_MAP`); other data needs those edited.
- Fake order detection. It checks formats, not whether an order is real.
- Protection after export or later editing. CSV files show the leading apostrophe in some programs, and pasting values with conversion on can turn text back into a formula (see [SECURITY.md](SECURITY.md)).
- More email than your Google account allows. Daily email quotas apply.

## Screenshots

1. [Dashboard](screenshots/01-dashboard.png): LibreOffice render of the Excel dashboard
2. [Raw vs clean](screenshots/02-raw-vs-clean.png): LibreOffice render of the Raw and Clean sheets
3. [Weekly report email](screenshots/03-weekly-report-email.png): the dry-run email body in Chrome

## Version, updates and support

Version 1.0.1 (2026-12-08). Changes: [CHANGELOG.md](CHANGELOG.md).

**Updates.** Each update replaces the ZIP on the samples page (https://ternkiln-studio.netlify.app/samples/) and is listed in the CHANGELOG.md inside it. Code fixes get a new version number; documentation-only changes keep the number and are listed by date. To see whether your copy is current, compare the top entry of CHANGELOG.md in that ZIP with the one in your copy. If your copy runs fewer than 16 tests in `node --test tests/apps_script.test.mjs`, it is the first copy from before 2026-12-07 19:48 UTC: replace it. If you already copied `Code.gs` into a sheet, paste the new file over it in the Apps Script editor, then set your `CONFIG` values (recipients, `DRY_RUN`, report day and hour) again.

**Support.** Questions, a bug or a security report: ternkilnstudio@gmail.com. Please include the version and the step or command you ran.

Sources and licences: [SOURCES.md](SOURCES.md). Licence: MIT ([LICENSE](LICENSE)).
