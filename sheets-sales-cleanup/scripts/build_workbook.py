"""Builds output/sales_report.xlsx (Excel version of the demo, SAMPLE DATA).

Inputs: data/orders_raw.csv (before), output/orders_clean.csv, output/exceptions.csv and
output/summary_cells.json, all written by scripts/run_pipeline.mjs from apps-script/Code.gs,
so Excel and Google Sheets use the same cleaning rules and the same summary formulas.
Run: python3 scripts/build_workbook.py   (needs openpyxl)"""
import csv
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.chart import BarChart, LineChart, Reference
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "output" / "sales_report.xlsx"
HEAD_FILL = PatternFill("solid", fgColor="1F2937")
HEAD_FONT = Font(bold=True, color="FFFFFF")
TILE_FILL = PatternFill("solid", fgColor="F3F4F6")
THIN = Side(style="thin", color="D1D5DB")
MONEY = '"$"#,##0.00'


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.reader(f))


def landscape(ws):
    ws.page_setup.orientation = "landscape"
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.print_options.gridLines = False


FORMULA_START = ("=", "+", "-", "@", "\t", "\r")


def table_sheet(wb, title, rows, widths, typed=None):
    """Writes CSV rows as data. Text is never allowed to become a formula: openpyxl would store a
    string that starts with "=" as one, so such cells are written as explicit text cells with the
    "quote prefix" flag (what Excel sets when you type a leading apostrophe)."""
    ws = wb.create_sheet(title)
    for r, row in enumerate(rows, start=1):
        for c, value in enumerate(row, start=1):
            if r > 1 and typed and c in typed:
                value = typed[c](value)
            cell = ws.cell(row=r, column=c, value=value)
            if isinstance(value, str) and value.startswith(FORMULA_START):
                cell.value = value
                cell.data_type = "s"
                cell.quotePrefix = True
            if r == 1:
                cell.fill, cell.font = HEAD_FILL, HEAD_FONT
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    landscape(ws)
    return ws


def main():
    raw = read_csv(ROOT / "data" / "orders_raw.csv")
    clean = read_csv(ROOT / "output" / "orders_clean.csv")
    exceptions = read_csv(ROOT / "output" / "exceptions.csv")
    cells = json.loads((ROOT / "output" / "summary_cells.json").read_text())

    wb = Workbook()
    dash = wb.active
    dash.title = "Dashboard"

    # Before: raw text exactly as received. After: typed, normalised rows.
    as_int = lambda v: int(float(v))
    as_float = lambda v: float(v)
    clean_ws = table_sheet(wb, "Clean", clean, [11, 12, 9, 24, 9, 16, 18, 9, 11, 11, 11], {8: as_int, 9: as_float, 10: as_float})
    for row in clean_ws.iter_rows(min_row=2, min_col=9, max_col=10):
        for cell in row:
            cell.number_format = MONEY
    exc_ws = table_sheet(wb, "Exceptions", exceptions, [9, 11, 28, 110], {1: as_int})
    raw_ws = table_sheet(wb, "Raw", raw, [11, 13, 24, 9, 18, 18, 6, 12, 10])
    for row in raw_ws.iter_rows(min_row=2):
        for cell in row:
            cell.number_format = "@"

    summary = wb.create_sheet("Summary", 1)
    for a1, value in cells.items():
        summary[a1] = value
    summary["A1"].font = Font(bold=True, size=14)
    for a1 in ["A3", "A4", "A5", "A6", "A7", "A9", "A10", "A11", "A12"]:
        summary[a1].font = Font(bold=True)
    for rng in ["D3:G3", "D10:G10", "D17:F17"]:
        for row in summary[rng]:
            for cell in row:
                cell.fill, cell.font = HEAD_FILL, HEAD_FONT
    for a1 in ["B3", "B5", "B6"] + [f"E{r}" for r in list(range(4, 8)) + list(range(11, 15)) + list(range(18, 21))]:
        summary[a1].number_format = MONEY
    for r in list(range(4, 8)) + list(range(11, 15)):
        summary[f"G{r}"].number_format = "0.0%"
    for col, w in zip("ABCDEFG", [26, 16, 3, 18, 15, 12, 9]):
        summary.column_dimensions[col].width = w
    landscape(summary)

    # Dashboard: one page, KPI tiles from Summary plus three charts.
    dash["A1"] = "Sales dashboard"
    dash["A1"].font = Font(bold=True, size=20)
    dash["A2"] = "SAMPLE DATA. Paid orders only; every figure is a formula on the Clean sheet."
    dash["A2"].font = Font(italic=True, color="B45309")
    tiles = [("Paid revenue", "=Summary!B3", MONEY), ("Paid orders", "=Summary!B4", "0"),
             ("Average order", "=Summary!B5", MONEY), ("Refunded", "=Summary!B6", MONEY),
             ("Rows in = clean + exceptions", "=Summary!B12", "@")]
    for i, (label, formula, fmt) in enumerate(tiles):
        col = 1 + i * 3
        dash.merge_cells(start_row=4, start_column=col, end_row=4, end_column=col + 2)
        dash.merge_cells(start_row=5, start_column=col, end_row=5, end_column=col + 2)
        top, val = dash.cell(row=4, column=col, value=label), dash.cell(row=5, column=col, value=formula)
        top.font, val.font = Font(size=10, color="6B7280"), Font(bold=True, size=18)
        val.number_format = fmt
        for r in (4, 5):
            for c in range(col, col + 3):
                cell = dash.cell(row=r, column=c)
                cell.fill = TILE_FILL
                cell.alignment = Alignment(horizontal="center", vertical="center")
                cell.border = Border(top=THIN if r == 4 else None, bottom=THIN if r == 5 else None,
                                     left=THIN if c == col else None, right=THIN if c == col + 2 else None)
    dash.row_dimensions[5].height = 34
    for c in range(1, 16):
        dash.column_dimensions[get_column_letter(c)].width = 10

    def bar(title, ref_rows, anchor):
        ch = BarChart()
        ch.type, ch.style, ch.title, ch.legend = "col", 10, title, None
        ch.add_data(Reference(summary, min_col=5, min_row=ref_rows[0] - 1, max_row=ref_rows[1]), titles_from_data=True)
        ch.set_categories(Reference(summary, min_col=4, min_row=ref_rows[0], max_row=ref_rows[1]))
        ch.y_axis.numFmt = '"$"#,##0'
        ch.y_axis.majorGridlines = None
        ch.height, ch.width = 7.5, 12.5
        dash.add_chart(ch, anchor)

    bar("Paid revenue by category", (4, 7), "A7")
    bar("Paid revenue by region", (11, 14), "H7")
    line = LineChart()
    line.title, line.style, line.legend = "Paid revenue by month", 12, None
    line.add_data(Reference(summary, min_col=5, min_row=17, max_row=20), titles_from_data=True)
    line.set_categories(Reference(summary, min_col=4, min_row=18, max_row=20))
    line.y_axis.numFmt = '"$"#,##0'
    for series in line.series:
        series.smooth = False
    line.height, line.width = 7.5, 26
    dash.add_chart(line, "A23")
    landscape(dash)
    dash.page_setup.fitToHeight = 1

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"wrote {OUT}: sheets {wb.sheetnames}, raw {len(raw) - 1}, clean {len(clean) - 1}, exceptions {len(exceptions) - 1}")


if __name__ == "__main__":
    main()
