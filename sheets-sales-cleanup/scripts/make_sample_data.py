"""Writes data/orders_raw.csv: 80 rows of SAMPLE DATA with deliberate mess.
Deterministic (fixed seed), so the expected results never change. Run: python3 scripts/make_sample_data.py"""
import csv
import random
from datetime import date, timedelta
from pathlib import Path

random.seed(2026)
OUT = Path(__file__).resolve().parent.parent / "data" / "orders_raw.csv"
MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
CUSTOMERS = ["Acorn Test Studio", "Bluefin Demo Labs", "Harbor Mock Freight", "Quill Fixture Media",
             "Pinecrest Example Ltd", "Northgate Sample Co", "Ember Placeholder Inc", "Juniper Dummy Goods"]
REGIONS = {"North": ["North", "north", " NORTH", "N"], "South": ["South", "south ", "S"],
           "East": ["East", "EAST", "e"], "West": ["West", "west", "W "]}
CATEGORIES = {
    "Electronics": (["Electronics", "electronics ", "Elec.", "ELECTRONIC"], [("USB-C Dock", 129.0), ("Wireless Headset", 89.5), ("27in Monitor", 1049.0)]),
    "Home & Garden": (["Home & Garden", "home and garden", "HOME/GARDEN", "Home-Garden"], [("Planter Set", 34.0), ("LED Lamp", 22.75), ("Tool Kit", 149.0)]),
    "Office Supplies": (["Office Supplies", "office", "OFFICE SUPPLIES", "Office-Supplies"], [("Paper Case", 41.0), ("Desk Organizer", 18.5), ("Ergo Chair", 389.0)]),
    "Sports": (["Sports", "sport", "Sports & Outdoors"], [("Yoga Mat", 25.0), ("Water Bottle", 12.0), ("Bike Light", 39.99)]),
}
STATUS = [("Paid", ["Paid", "paid", "PAID", "Paid "]), ("Refunded", ["Refunded", "refunded"]), ("Cancelled", ["Cancelled", "canceled"])]


def fmt_date(d, style):
    return [d.isoformat(), d.strftime("%d.%m.%Y"), f"{MONTHS[d.month - 1]} {d.day}, {d.year}", d.strftime("%Y/%m/%d")][style]


def fmt_money(v, style):
    return [f"${v:,.2f}", f"{v:g}", f"USD {v:.2f}", f"{v:,.2f}", f" {v:.2f} "][style]


rows = []
for i in range(72):
    cat = list(CATEGORIES)[i % 4]
    variants, products = CATEGORIES[cat]
    product, price = products[(i // 4) % 3]
    region = list(REGIONS)[(i * 7 + i // 4) % 4]
    st_name, st_variants = STATUS[0] if i % 9 not in (4, 7) else (STATUS[1] if i % 9 == 4 else STATUS[2])
    d = date(2026, 9, 1) + timedelta(days=(i * 37) % 91)
    rows.append({
        "Order ID": f"ORD-{1001 + i}",
        "Order Date": fmt_date(d, i % 4),
        "Customer": CUSTOMERS[i % 8] if i % 11 else "  " + CUSTOMERS[i % 8].upper() + " ",
        "Region": REGIONS[region][i % len(REGIONS[region])],
        "Category": variants[i % len(variants)],
        "Product": product,
        "Qty": [str(1 + i % 6), f"{1 + i % 6}.0", f" {1 + i % 6} "][i % 3],
        "Unit Price": fmt_money(price, i % 5),
        "Status": st_variants[i % len(st_variants)],
    })

# Deliberate problems (row index in the 72 base orders -> change)
rows[5]["Order Date"] = "TBD"                 # invalid date
rows[12]["Unit Price"] = ""                   # missing price
rows[19]["Qty"] = "two"                       # invalid quantity
rows[26]["Category"] = "Misc stuff"           # unknown category
rows[33]["Unit Price"] = "-15.00"             # negative price
rows[40]["Order Date"] = "2026-02-30"         # impossible date
rows[47]["Customer"] = ""                     # blank customer: kept as "(no name)", not an exception
rows[54]["Order ID"] = ""                     # missing order id
rows[61]["Status"] = "pending?"               # unknown status

# Duplicates: 5 exact copies and 3 re-typed ids (case/space), inserted later in the file
dupes = [dict(rows[i]) for i in (2, 9, 17, 30, 44)]
for i in (8, 21, 50):
    r = dict(rows[i]); r["Order ID"] = " " + r["Order ID"].lower() + " "; dupes.append(r)
for k, r in enumerate(dupes):
    rows.insert(56 + k * 3, r)  # always after the original row

assert len(rows) == 80
OUT.parent.mkdir(parents=True, exist_ok=True)
with OUT.open("w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
print(f"wrote {OUT} ({len(rows)} rows)")
