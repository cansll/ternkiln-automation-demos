# Security review: sales sheet cleanup (Google Sheets and Excel)

Reviewed: 2026-12-06 · `apps-script/Code.gs`, `apps-script/appsscript.json`, `scripts/run_pipeline.mjs`, `scripts/gas-mock.mjs`, `scripts/build_workbook.py`

This is a demo on sample data. The notes below describe what the scripts do to stay safe when you run them on a real order export, what you have to set up yourself, and what they do not protect against.

## Where untrusted input enters

| Input | Who controls it | Where it ends up |
|---|---|---|
| Cells of the `Raw` sheet / `data/orders_raw.csv` (order id, date, customer, region, category, product, quantity, price, status) | whoever typed the order: often a customer in a web shop form | `Clean` and `Exceptions` sheets, CSV files, the Excel workbook, the weekly report email |
| `CONFIG` in `Code.gs` (recipients, dry run, schedule) | you | who receives the report |

## Protections

- **Formula text stays text.** Google Sheets reads a string written by a script like typed input, and openpyxl stores a string that starts with `=` as a formula. A customer or product name such as `=IMPORTXML("http://...")` would therefore become a live formula that can send sheet data to another server. Every text cell that starts with `=`, `+`, `-`, `@`, tab or carriage return is written as plain text instead:
  - `Code.gs`: leading apostrophe before `setValues()` / `appendRow()` (Sheets and Excel read it as "this cell is text" and do not show it);
  - CSV files from `run_pipeline.mjs`: leading apostrophe;
  - `build_workbook.py`: explicit text cells with Excel's quote-prefix flag, for the Raw, Clean and Exceptions sheets.

  Numbers, including negative amounts, and dates are not touched. The only formulas in the outputs are the fixed summary formulas written by the script itself.
- **Validation before use.** Order ids, dates, quantities, prices, regions, categories and statuses are parsed against strict formats or fixed lists; everything else goes to `Exceptions` with a reason. Quantities and prices reach the Clean sheet as numbers.
- **Email body is escaped.** Text from the sheet is HTML-escaped before it goes into the report.
- **Minimum permissions** (`appsscript.json`): `spreadsheets.currentonly` (this spreadsheet only), `script.container.ui` (menu), `script.scriptapp` (weekly trigger), `script.send_mail`. No Drive access, no reading of mail, no external requests (`UrlFetchApp` is not used), not deployed as a web app.
- **Email off by default.** `DRY_RUN: true` and a reserved `example.com` recipient: nothing is sent until you change both.
- **No secrets.** The scripts need no API key or password, and none is stored anywhere.
- **Local scripts.** `run_pipeline.mjs` and `build_workbook.py` read and write only inside this folder, make no network calls and start no other programs. The optional `screenshots.py` starts LibreOffice and a local browser to render the outputs.

Tests: `tests/apps_script.test.mjs` (section "security") and `tests/test_workbook.py` (`FormulaTextTest`, recalculated in LibreOffice).

## What you need to do

1. **Import raw data as text.** In the Sheets import dialog set *Convert text to numbers, dates, and formulas* to **No** (README, step 1). If you leave it on, Sheets itself turns formula text into formulas in the `Raw` tab before the script runs.
2. **Check the recipients** in `CONFIG.REPORT_RECIPIENTS` before you set `DRY_RUN: false`. The report contains revenue figures and customer names.
3. **Review the permission prompt** when you first run the script: it should list only the four scopes above.
4. **Share the spreadsheet narrowly.** Anyone with edit access can change the script and the trigger, and the trigger runs with the authority of the person who installed it.

## Remaining risk

- **The apostrophe behaviour was verified with the test stand-in and LibreOffice, not on Google's servers.** It is the documented way to enter text in Sheets, but run the README setup once with a test row whose product is `=1+1` (add it to a copy of `data/orders_raw.csv` before the import in step 1, as the README's "Limits" section shows) and confirm that the Clean sheet shows the text `=1+1`, not `2`.
- **CSV files show the apostrophe** in programs that do not treat it as a text marker, and anything that reads the CSV by program should strip one leading apostrophe.
- **Other spreadsheet programs or later editing** can turn text back into a formula, for example if someone removes the apostrophe by hand or pastes values into a new sheet with conversion enabled.
- **Data quality is not security.** The script accepts any customer or product text that is not a formula; it does not detect fake orders.
- **The Google account** that owns the sheet and the trigger (its password, second factor and sharing settings) is outside these scripts.

Questions or a report: ternkilnstudio@gmail.com
