"""Render pages of scanned PDFs to PNG so they can be transcribed into data/manual/<id>.json.

Usage: python scripts/render_pages.py <pdf> <out_dir> [first_page] [last_page] [dpi]
Pages are 1-based and inclusive.
"""
import sys
from pathlib import Path

import pymupdf

pdf, out = Path(sys.argv[1]), Path(sys.argv[2])
doc = pymupdf.open(pdf)
first = int(sys.argv[3]) if len(sys.argv) > 3 else 1
last = int(sys.argv[4]) if len(sys.argv) > 4 else doc.page_count
dpi = int(sys.argv[5]) if len(sys.argv) > 5 else 110
out.mkdir(parents=True, exist_ok=True)
for i in range(first - 1, min(last, doc.page_count)):
    doc[i].get_pixmap(dpi=dpi).save(out / f"p{i + 1:03d}.png")
print(f"{pdf.name}: {doc.page_count} pages, rendered {first}-{min(last, doc.page_count)} -> {out}")
