"""Extract DECA MC exams (PDF) into JSON for the quiz app.

Usage:  python scripts/extract.py            (run from quiz/)
Output: public/data/index.json, public/data/exams/<id>.json,
        public/data/img/<id>/q<N>.png, extract_report.md
"""
from __future__ import annotations

import json
import re
import shutil
import sys
from pathlib import Path

import pymupdf

QUIZ = Path(__file__).resolve().parent.parent
ROOT = QUIZ.parent                      # folder holding the cluster folders
OUT = QUIZ / "public" / "data"
MANUAL = QUIZ / "data" / "manual"
OVERRIDES = QUIZ / "data" / "overrides"
SKIP = QUIZ / "data" / "skip.json"      # {"<id>": "reason"} exams to leave out on purpose

LETTERS = "ABCD"
FIGURE_WORDS = re.compile(
    r"\b(the (following|above|below) (table|chart|graph|figure|illustration|diagram|exhibit|information|"
    r"income statement|balance sheet)|(table|chart|graph|figure|illustration|diagram|exhibit|information|data) "
    r"(below|above|shown)|review the following|review the information)\b",
    re.I,
)

# ---------------------------------------------------------------- helpers

def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def clean(s: str) -> str:
    s = s.replace("�", "'").replace(" ", " ").replace("‐", "-")
    s = s.replace("", "•")
    return re.sub(r"\s+", " ", s).strip()


def join(parts: list[str]) -> str:
    return clean(" ".join(parts))


def exam_meta(pdf: Path) -> dict:
    rel = pdf.relative_to(ROOT)
    cluster = rel.parts[1] if len(rel.parts) > 3 else rel.parts[0].split("-2026")[0]
    folder = rel.parts[-2]
    m = re.match(r"([A-Za-z]+)_(\d{4})(?:_(\d+))?(?:\s*\((\d+)\))?", pdf.stem)
    stage, year = m.group(1), int(m.group(2))
    variant = int(m.group(3) or 1) + int(m.group(4) or 0)  # "X(1).pdf" (re-download) -> next variant
    collegiate = folder.lower() == "collegiate"
    level = "Collegiate" if collegiate else stage
    parts = [cluster] + (["collegiate"] if collegiate else []) + [stage, str(year)]
    if variant > 1:
        parts.append(f"v{variant}")
    title = f"{'Collegiate ' if collegiate else ''}{stage} {year}" + (f" (Set {variant})" if variant > 1 else "")
    return {
        "id": slug("-".join(parts)),
        "cluster": cluster,
        "level": level,
        "stage": stage,
        "year": year,
        "variant": variant,
        "title": title,
        "sourcePdf": str(rel).replace("\\", "/"),
    }


# ---------------------------------------------------------------- line extraction

HEADER_RES = [
    re.compile(r"^Test\s+\d+\b"),
    re.compile(r"Copyright\s*©|Copyright\s+\(c\)|^Copyright", re.I),
    re.compile(r"^\d{1,3}$"),                                   # page number
    re.compile(r"^[A-Z0-9 &+,\-—–/]*\bEXAM\b[A-Z0-9 &+,\-—–/]*(KEY)?\s*\d*$"),
    re.compile(r"^KEY\s*\d*$"),
    re.compile(r"^Posted online", re.I),
    re.compile(r"^\d{4}\s+HS"),                             # "2011 HS ICDC  MARKETING CLUSTER EXAM"
]


def is_header(t: str) -> bool:
    return any(r.search(t) for r in HEADER_RES)


def page_lines(page) -> list[dict]:
    """Return text lines with bboxes, sorted top-to-bottom, left-to-right."""
    out = []
    d = page.get_text("dict")
    for b in d["blocks"]:
        if b.get("type") != 0:
            continue
        for ln in b["lines"]:
            txt = "".join(s["text"] for s in ln["spans"])
            if not txt.strip():
                continue
            x0, y0, x1, y1 = ln["bbox"]
            out.append({"t": txt, "x": x0, "y0": y0, "y1": y1})
    out.sort(key=lambda l: (round(l["y0"] / 3), l["x"]))
    # merge fragments that share a baseline into one visual line unless they look like separate choices
    merged: list[dict] = []
    for l in out:
        if merged and abs(merged[-1]["y0"] - l["y0"]) < 2.5 and not re.match(r"^\s*[A-D]\.\s", l["t"]):
            merged[-1]["t"] += " " + l["t"]
            merged[-1]["y1"] = max(merged[-1]["y1"], l["y1"])
        else:
            merged.append(dict(l))
    return merged


def doc_lines(doc) -> list[dict]:
    lines = []
    for pno, page in enumerate(doc):
        h = page.rect.height
        for l in page_lines(page):
            t = clean(l["t"])
            if not t or is_header(t):
                continue
            lines.append({"t": t, "p": pno, "y0": l["y0"], "y1": l["y1"], "ph": h})
    return lines


# ---------------------------------------------------------------- parsing

KEY_ENTRY = re.compile(r"^(\d{1,3})\s*\.\s*([A-D])\s*\.?$")
Q_START = re.compile(r"^(\d{1,3})\s*\.\s+(.*)$")
CHOICE = re.compile(r"^([A-D])\s*\.\s*(.*)$")
INLINE_CHOICE = re.compile(r"\s{1,}([B-D])\.\s+(?=\S)")


def find_key_start(lines: list[dict]) -> int:
    for i, l in enumerate(lines):
        if KEY_ENTRY.match(l["t"]) and int(KEY_ENTRY.match(l["t"]).group(1)) == 1:
            return i
    return -1


def split_inline_choices(t: str) -> list[str]:
    """'A. foo   C. bar' -> ['A. foo', 'C. bar'] (only when line starts with a choice)."""
    if not CHOICE.match(t):
        return [t]
    pieces, last = [], 0
    for m in re.finditer(r"\s+(?=[B-D]\.\s)", t):
        seg = t[last:m.start()].strip()
        # only split if the remaining text genuinely starts a later letter
        pieces.append(seg)
        last = m.end()
    pieces.append(t[last:].strip())
    # validate: letters strictly from the set, no duplicates; else keep original
    letters = [p[0] for p in pieces]
    if len(pieces) > 1 and all(CHOICE.match(p) for p in pieces) and len(set(letters)) == len(letters):
        return pieces
    return [t]


STOP_RE = re.compile(r"^(Test Number \d+|CAUTION:|These test questions were developed|\d{4} HS ICDC|SAMPLE$)")
PREAMBLE_RE = re.compile(r"^(Review|Read|Use|Refer to|Study|Look at|Consider)\b.*(following|below|information|questions?)", re.I)


def parse_questions(lines: list[dict], lenient: bool = False) -> list[dict]:
    """lenient (OCR input): a choice list may start at any letter, e.g. when "A." was not recognised."""
    qs: list[dict] = []
    cur = None
    mode = None  # "stem" | letter
    expected = 1
    started = False
    pending: list[str] = []
    for l in lines:
        t = l["t"]
        m = Q_START.match(t)
        num, text = (int(m.group(1)), m.group(2)) if m else (None, t)
        if (lenient and num is None and cur is not None and len(cur["choices"]) >= 3 and not CHOICE.match(t)
                and (l["p"] != cur["pEnd"] or l["y0"] - cur["yEnd"] > 40) and re.match(r"^[A-Z\"'(]", t)):
            num = expected  # OCR lost the question number: a big gap after a full question starts the next
        if num == expected and (cur is None or len(cur["choices"]) >= 2):
            stem = ([join(pending)] if pending else []) + [text]
            p0, y0 = pending_pos if pending else (l["p"], l["y0"])
            pending = []
            cur = {"n": expected, "stem": stem, "choices": {}, "p": p0, "y0": y0,
                   "pEnd": l["p"], "yEnd": l["y1"], "ph": l["ph"]}
            qs.append(cur)
            mode = "stem"
            expected += 1
            started = True
            continue
        if not started:
            continue
        if STOP_RE.search(t):
            started = False  # cover/back page reached; ignore until next numbered question
            continue
        if mode == "D" and PREAMBLE_RE.match(t):
            mode = "pre"
            pending_pos = (l["p"], l["y0"])
        if mode == "pre":
            pending.append(t)
            continue
        for piece in split_inline_choices(t):
            cm = CHOICE.match(piece)
            if cm and cm.group(1) not in cur["choices"] and (
                mode == "stem" and (cm.group(1) == "A" or lenient) or mode in LETTERS
            ):
                mode = cm.group(1)
                cur["choices"][mode] = [cm.group(2)]
                if mode == "A":
                    cur["pA"], cur["yA"] = l["p"], l["y0"]
            elif mode == "stem":
                cur["stem"].append(piece)
            else:
                cur["choices"][mode].append(piece)
        cur["pEnd"], cur["yEnd"] = l["p"], l["y1"]
    for q in qs:
        q["stem"] = join(q["stem"])
        q["choices"] = {k: join(v) for k, v in sorted(q["choices"].items())}
    return qs


SOURCE_RE = re.compile(r"^SOURCE\s*:\s*(.*)$", re.I)
PI_RE = re.compile(r"^([A-Z]{2,3})\s*:\s*(\d{3})\b\s*[-—–:]?\s*(.*)$")


def parse_key(lines: list[dict]) -> dict[int, dict]:
    entries: dict[int, dict] = {}
    cur = None
    expected = 1
    for l in lines:
        t = l["t"]
        m = KEY_ENTRY.match(t)
        if m and int(m.group(1)) == expected:
            cur = {"n": expected, "answer": m.group(2), "body": [], "sources": []}
            entries[expected] = cur
            expected += 1
            continue
        if cur is None:
            continue
        sm = SOURCE_RE.match(t)
        if sm:
            cur["sources"].append([sm.group(1)])
        elif cur["sources"]:
            cur["sources"][-1].append(t)
        else:
            cur["body"].append(t)

    for e in entries.values():
        body = e.pop("body")
        sources = [join(s) for s in e.pop("sources")]
        pi = None
        if sources:
            pm = PI_RE.match(sources[0])
            if pm:
                pi = {"code": f"{pm.group(1)}:{pm.group(2)}", "area": pm.group(1), "text": clean(pm.group(3))}
                sources = sources[1:]
            else:
                gm = re.match(r"^(.+?)\s+Grade\s+\d+$", sources[0])
                if gm:  # PFL style: "SOURCE: Saving Grade 12"
                    pi = {"code": "", "area": gm.group(1), "text": gm.group(1)}
                    sources = sources[1:]
        # PFL-2015 style: answer text / topic / "Rationale: ..."
        ri = next((i for i, b in enumerate(body) if b.lower().startswith("rationale:")), None)
        if ri is not None:
            pre = body[:ri]
            rat = [body[ri].split(":", 1)[1]] + body[ri + 1:]
            topic = [p for p in pre[1:] if p.lower() not in ("basic", "intermediate", "advanced")]
            if pi is None and topic:
                t0 = join(topic)
                am = re.match(r"^([A-Za-z ]+?)\s*[^A-Za-z ]", t0)
                area = am.group(1).strip() if am else ""
                if "knowledge" in area.lower() or len(area.split()) > 3:
                    area = ""
                pi = {"code": "", "area": area, "text": t0}
            e["rationale"] = (join(pre[:1]) + ". " if pre else "") + join(rat)
        else:
            e["rationale"] = join(body)
        e["pi"] = pi
        e["sources"] = sources
    return entries


# ---------------------------------------------------------------- figures

def crop_figures(doc, exam_id: str, qs: list[dict]) -> None:
    img_pages: dict[int, list] = {}
    draw_pages: dict[int, list] = {}
    for q in qs:
        p = q["p"]
        if p not in img_pages:
            page = doc[p]
            boxes = [pymupdf.Rect(i["bbox"]) for i in page.get_image_info()]
            img_pages[p] = [b for b in boxes if b.width > 40 and b.height > 25]
            draw_pages[p] = [pymupdf.Rect(d["rect"]) for d in page.get_drawings()]
    for i, q in enumerate(qs):
        page = doc[q["p"]]
        nxt = qs[i + 1] if i + 1 < len(qs) else None
        if q.get("pA") == q["p"]:
            y_end = q["yA"] - 2
        elif nxt and nxt["p"] == q["p"]:
            y_end = nxt["y0"] - 2
        else:
            y_end = page.rect.height - 40
        region = pymupdf.Rect(20, q["y0"] - 4, page.rect.width - 20, y_end)
        has_img = any(b.intersects(region) for b in img_pages.get(q["p"], []))
        # vector tables/charts: many drawing paths inside region
        draws = [r for r in draw_pages[q["p"]] if r.intersects(region) and r.height < region.height]
        has_table = len(draws) >= 6
        stem_text = q["stem"] if isinstance(q["stem"], str) else " ".join(q["stem"])
        if not (has_img or has_table or FIGURE_WORDS.search(stem_text)):
            continue
        d = OUT / "img" / exam_id
        d.mkdir(parents=True, exist_ok=True)
        pix = page.get_pixmap(clip=region, dpi=150)
        name = f"q{q['n']}.png"
        pix.save(d / name)
        q["images"] = [f"data/img/{exam_id}/{name}"]


# ---------------------------------------------------------------- main

def validate(qs: list[dict], n_expected: int | None = None) -> list[str]:
    errs = []
    if not qs:
        return ["no questions parsed"]
    for q in qs:
        if sorted(q["choices"]) != list(LETTERS):
            errs.append(f"Q{q['n']}: choices {''.join(sorted(q['choices']))}")
        if not q.get("answer") or q["answer"] not in LETTERS:
            errs.append(f"Q{q['n']}: no answer")
        elif not q.get("rationale"):
            errs.append(f"Q{q['n']}: empty rationale")
        if not q["stem"]:
            errs.append(f"Q{q['n']}: empty stem")
    return errs


def deep_merge(base: dict, patch: dict) -> dict:
    for k, v in patch.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            deep_merge(base[k], v)
        else:
            base[k] = v
    return base


def apply_overrides(exam: dict) -> bool:
    """Merge data/overrides/<id>.json (per-question field patches, optional "drop" list) into an exam."""
    ov = OVERRIDES / f"{exam['id']}.json"
    if not ov.exists():
        return False
    patch = json.loads(ov.read_text(encoding="utf-8"))
    byn = {q["n"]: q for q in exam["questions"]}
    for n, p in patch.get("questions", {}).items():
        if int(n) in byn:
            deep_merge(byn[int(n)], p)
    drop = set(patch.get("drop", []))
    exam["questions"] = [q for q in exam["questions"] if q["n"] not in drop]
    return True


def process(pdf: Path) -> tuple[dict | None, str, list[str]]:
    meta = exam_meta(pdf)
    eid = meta["id"]
    manual = MANUAL / f"{eid}.json"
    if manual.exists():
        exam = deep_merge(dict(meta), json.loads(manual.read_text(encoding="utf-8")))
        exam.pop("_source", None)
        for q in exam["questions"]:
            q.pop("_check", None)
        apply_overrides(exam)
        return exam, "manual", validate(exam["questions"])

    doc = pymupdf.open(pdf)
    lines = doc_lines(doc)
    if sum(len(l["t"]) for l in lines) < 1000:
        return None, "scanned (no text layer)", []
    key_pdf = pdf.with_name(pdf.stem + "_Key.pdf")
    if key_pdf.exists():
        key_lines = doc_lines(pymupdf.open(key_pdf))
        ks = find_key_start(key_lines)
        if ks < 0:
            return None, "separate key file unparseable", []
        key_lines = key_lines[ks:]
        ks = len(lines)
    else:
        ks = find_key_start(lines)
        if ks < 0:
            return None, "no answer key", []
        key_lines = lines[ks:]
    tn = re.search(r"Test\s+(\d{3,5})", " ".join(p.get_text() for p in doc[:3]))
    meta["testNumber"] = tn.group(1) if tn else None

    qs = parse_questions(lines[:ks])
    key = parse_key(key_lines)
    for q in qs:
        k = key.get(q["n"])
        if k:
            q.update({"answer": k["answer"], "rationale": k["rationale"], "pi": k["pi"], "sources": k["sources"]})
    errs = validate(qs)
    if len(key) != len(qs):
        errs.insert(0, f"{len(qs)} questions vs {len(key)} key entries")
    crop_figures(doc, eid, qs)
    for q in qs:
        for f in ("p", "y0", "pEnd", "yEnd", "ph", "pA", "yA"):
            q.pop(f, None)
    exam = dict(meta, questions=qs)
    if apply_overrides(exam):
        errs = validate(exam["questions"])
    return exam, "parsed", errs


def main() -> None:
    only = sys.argv[1:]  # optional substrings to filter PDFs (debugging)
    if not only:
        if (OUT / "exams").exists():
            shutil.rmtree(OUT / "exams")
        if (OUT / "img").exists():
            shutil.rmtree(OUT / "img")
    (OUT / "exams").mkdir(parents=True, exist_ok=True)
    skip = json.loads(SKIP.read_text(encoding="utf-8")) if SKIP.exists() else {}

    pdfs = sorted(p for p in ROOT.glob("*/*/*/*.pdf") if not p.stem.endswith("_Key"))
    if only:
        pdfs = [p for p in pdfs if any(o.lower() in str(p).lower() for o in only)]
    catalog, report = [], []
    seen: dict[str, str] = {}
    for pdf in pdfs:
        meta = exam_meta(pdf)
        if meta["id"] in skip:
            report.append((meta, "skipped", [skip[meta["id"]]]))
            continue
        try:
            exam, how, errs = process(pdf)
        except Exception as e:  # noqa: BLE001
            exam, how, errs = None, f"error: {e!r}", []
        if exam is None:
            report.append((meta, how, errs))
            continue
        status = "OK" if not errs else "ERRORS"
        report.append((meta, f"{how} {status} ({len(exam['questions'])} Q)", errs))
        if errs and how != "manual":
            # drop broken questions rather than whole exam only if few are broken
            bad = {int(m.group(1)) for e in errs if (m := re.match(r"Q(\d+):", e))}
            if len(bad) > 5 or any(not e.startswith("Q") and "key entries" not in e for e in errs):
                continue
            exam["questions"] = [q for q in exam["questions"] if q["n"] not in bad]
        fp = "|".join(q["stem"] for q in exam["questions"][:10])
        if fp in seen:
            report[-1] = (meta, f"duplicate of `{seen[fp]}` (skipped)", [])
            continue
        seen[fp] = exam["id"]
        (OUT / "exams" / f"{exam['id']}.json").write_text(
            json.dumps(exam, ensure_ascii=False, indent=1), encoding="utf-8")
        catalog.append({k: exam.get(k) for k in ("id", "cluster", "level", "stage", "year", "variant", "title")}
                       | {"questionCount": len(exam["questions"])})

    if not only:
        catalog.sort(key=lambda e: (e["cluster"], e["level"], -e["year"], e["variant"]))
        (OUT / "index.json").write_text(json.dumps({"exams": catalog}, ensure_ascii=False, indent=1), encoding="utf-8")

    lines = ["# Extraction report", "", f"Included exams: **{len(catalog)}** of {len(pdfs)} PDFs", ""]
    for meta, how, errs in report:
        lines.append(f"- `{meta['id']}` — {how}  ({meta['sourcePdf']})")
        for e in errs[:12]:
            lines.append(f"    - {e}")
        if len(errs) > 12:
            lines.append(f"    - … {len(errs) - 12} more")
    (QUIZ / ("extract_report.md" if not only else "extract_report.partial.md")).write_text(
        "\n".join(lines) + "\n", encoding="utf-8")
    ok = sum(1 for _, h, e in report if "OK" in h)
    print(f"{len(catalog)} exams written; {ok} clean; report -> extract_report.md")


if __name__ == "__main__":
    main()
