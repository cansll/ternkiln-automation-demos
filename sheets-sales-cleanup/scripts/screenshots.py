"""Gallery screenshots (1600x1200) from the real outputs:
01 dashboard and 02 raw-vs-clean are LibreOffice renders of output/sales_report.xlsx,
03 is output/weekly_report.html (the dry-run email body) rendered by headless Chrome.
Run after the pipeline: python3 scripts/screenshots.py   (needs LibreOffice, poppler-utils, Pillow, Chrome)"""
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
SHOTS = ROOT / "screenshots"
W, H, PAD = 1600, 1200, 40
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def font(size):
    try:
        return ImageFont.truetype(FONT, size)
    except OSError:
        return ImageFont.load_default()


def trim(img):
    bg = Image.new(img.mode, img.size, (255, 255, 255))
    box = ImageChops.difference(img, bg).getbbox()
    return img.crop(box) if box else img


def fit(img, max_w, max_h):
    scale = min(max_w / img.width, max_h / img.height)
    return img.resize((int(img.width * scale), int(img.height * scale)), Image.LANCZOS)


def pages(tmp):
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    subprocess.run([soffice, "--headless", "--convert-to", "pdf", "--outdir", str(tmp), str(ROOT / "output" / "sales_report.xlsx")],
                   check=True, capture_output=True, timeout=180)
    subprocess.run(["pdftoppm", "-r", "170", "-png", str(tmp / "sales_report.pdf"), str(tmp / "p")], check=True)
    found = sorted(tmp.glob("p-*.png"))
    text = lambda i: subprocess.run(["pdftotext", "-f", str(i), "-l", str(i), str(tmp / "sales_report.pdf"), "-"],
                                    capture_output=True, text=True).stdout
    index = {}
    for i, _ in enumerate(found, start=1):
        first = text(i).strip().split("\n")[0]
        for key, marker in (("dashboard", "Sales dashboard"), ("clean", "order_id"), ("raw", "Order ID"), ("exceptions", "raw_row")):
            if first.startswith(marker) and key not in index:
                index[key] = Image.open(found[i - 1]).convert("RGB")
    return index


def labelled(canvas, img, top, label):
    d = ImageDraw.Draw(canvas)
    d.text((PAD, top), label, fill=(17, 24, 39), font=font(26))
    canvas.paste(img, (PAD, top + 44))
    d.rectangle([PAD - 1, top + 43, PAD + img.width, top + 44 + img.height], outline=(209, 213, 219))
    return top + 44 + img.height


def main():
    SHOTS.mkdir(exist_ok=True)
    tmp = Path(tempfile.mkdtemp())
    p = pages(tmp)

    dash = fit(trim(p["dashboard"]), W - 2 * PAD, H - 2 * PAD)
    canvas = Image.new("RGB", (W, H), "white")
    canvas.paste(dash, ((W - dash.width) // 2, (H - dash.height) // 2))
    canvas.save(SHOTS / "01-dashboard.png")

    canvas = Image.new("RGB", (W, H), "white")
    raw, clean = trim(p["raw"]), trim(p["clean"])
    raw = fit(raw.crop((0, 0, raw.width, int(raw.width * 0.30))), W - 2 * PAD, 480)
    clean = fit(clean.crop((0, 0, clean.width, int(clean.width * 0.30))), W - 2 * PAD, 480)
    y = labelled(canvas, raw, PAD - 10, "Before: Raw sheet as received (sample data)")
    labelled(canvas, clean, y + 40, "After: Clean sheet (normalised, deduplicated, typed)")
    canvas.save(SHOTS / "02-raw-vs-clean.png")

    chrome = shutil.which("google-chrome") or shutil.which("chromium") or shutil.which("chromium-browser")
    subprocess.run([chrome, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--window-size={W},{H}",
                    f"--screenshot={SHOTS / '03-weekly-report-email.png'}", (ROOT / "output" / "weekly_report.html").as_uri()],
                   check=True, capture_output=True, timeout=120)
    for f in sorted(SHOTS.glob("*.png")):
        print(f.name, Image.open(f).size)


if __name__ == "__main__":
    main()
