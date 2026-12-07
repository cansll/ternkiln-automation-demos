"""Checks output/sales_report.xlsx after a real recalculation in LibreOffice (headless):
no formula errors, totals equal the script's own totals, row counts reconcile.
Run: python3 -m unittest tests/test_workbook.py   (needs openpyxl and LibreOffice `soffice`)"""
import csv
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "output" / "sales_report.xlsx"
ERRORS = ("#REF!", "#VALUE!", "#DIV/0!", "#NAME?", "#N/A", "#NUM!", "#NULL!", "Err:")


def recalculated():
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise unittest.SkipTest("LibreOffice not installed")
    out = Path(tempfile.mkdtemp())
    subprocess.run([soffice, "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(out), str(XLSX)],
                   check=True, capture_output=True, timeout=180)
    return load_workbook(out / XLSX.name, data_only=True)


HOSTILE = ['=IMPORTXML("http://198.51.100.7/x","//a")', "=1+1", "+1+1", "-2+3", "@SUM(1,1)", "\t=1+1"]


class FormulaTextTest(unittest.TestCase):
    """Text that looks like a formula must stay text in the Excel file, also after a recalculation."""

    def test_text_cells_never_become_formulas(self):
        import sys
        sys.path.insert(0, str(ROOT / "scripts"))
        import build_workbook
        from openpyxl import Workbook

        wb = Workbook()
        rows = [["order_id", "product", "quantity"]] + [[f"ORD-900{i}", text, "2"] for i, text in enumerate(HOSTILE)]
        build_workbook.table_sheet(wb, "Clean", rows, [11, 40, 9], {3: lambda v: int(float(v))})
        ws = wb["Clean"]
        for i, text in enumerate(HOSTILE, start=2):
            self.assertEqual(ws.cell(row=i, column=2).data_type, "s", text)
            self.assertEqual(ws.cell(row=i, column=2).value, text)
            self.assertEqual(ws.cell(row=i, column=3).value, 2)
        out = Path(tempfile.mkdtemp())
        wb.save(out / "hostile.xlsx")
        soffice = shutil.which("soffice") or shutil.which("libreoffice")
        if not soffice:
            raise unittest.SkipTest("LibreOffice not installed")
        subprocess.run([soffice, "--headless", "--calc", "--convert-to", "xlsx", "--outdir", str(out / "recalc"), str(out / "hostile.xlsx")],
                       check=True, capture_output=True, timeout=180)
        again = load_workbook(out / "recalc" / "hostile.xlsx", data_only=True)["Clean"]
        for i, text in enumerate(HOSTILE, start=2):
            self.assertEqual(again.cell(row=i, column=2).value, text, "still the typed text after a recalculation")


class WorkbookTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.wb = recalculated()
        cls.formulas = load_workbook(XLSX)
        cls.summary = json.loads((ROOT / "output" / "summary.json").read_text())

    def test_sheets(self):
        self.assertEqual(self.wb.sheetnames, ["Dashboard", "Summary", "Clean", "Exceptions", "Raw"])

    def test_no_formula_errors_and_every_formula_has_a_value(self):
        count = 0
        for ws in self.formulas.worksheets:
            for row in ws.iter_rows():
                for cell in row:
                    if isinstance(cell.value, str) and cell.value.startswith("="):
                        count += 1
                        value = self.wb[ws.title][cell.coordinate].value
                        self.assertIsNotNone(value, f"{ws.title}!{cell.coordinate} has no value")
                        self.assertFalse(str(value).startswith(ERRORS), f"{ws.title}!{cell.coordinate} = {value}")
        self.assertGreaterEqual(count, 35)

    def test_row_counts_reconcile(self):
        s = self.wb["Summary"]
        self.assertEqual((s["B9"].value, s["B10"].value, s["B11"].value), (80, 64, 16))
        self.assertEqual(s["B12"].value, "OK")
        self.assertEqual(self.wb["Dashboard"]["M5"].value, "OK")
        with open(ROOT / "data" / "orders_raw.csv", newline="", encoding="utf-8") as f:
            self.assertEqual(sum(1 for _ in csv.reader(f)) - 1, 80)

    def test_formula_totals_match_script_totals(self):
        s, j = self.wb["Summary"], self.summary
        self.assertAlmostEqual(s["B3"].value, j["paidRevenue"], places=2)
        self.assertEqual(s["B4"].value, j["paidOrders"])
        self.assertAlmostEqual(s["B5"].value, j["averageOrder"], places=2)
        self.assertAlmostEqual(s["B6"].value, j["refunded"], places=2)
        self.assertEqual(s["B7"].value, j["cancelled"])
        for start, key in ((4, "byCategory"), (11, "byRegion"), (18, "byMonth")):
            for i, item in enumerate(j[key]):
                self.assertEqual(s[f"D{start + i}"].value, item["name"])
                self.assertAlmostEqual(s[f"E{start + i}"].value, item["revenue"], places=2)
                self.assertEqual(s[f"F{start + i}"].value, item["orders"])

    def test_shares_add_up(self):
        s = self.wb["Summary"]
        self.assertAlmostEqual(sum(s[f"G{r}"].value for r in range(4, 8)), 1.0, places=6)
        self.assertAlmostEqual(sum(s[f"G{r}"].value for r in range(11, 15)), 1.0, places=6)

    def test_dashboard_has_three_charts(self):
        self.assertEqual(len(self.formulas["Dashboard"]._charts), 3)


if __name__ == "__main__":
    unittest.main()
