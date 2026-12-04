"""OCR scanned (image-only) exam PDFs into draft data/manual/<id>.json files.

Pipeline per scanned PDF:
  render pages (200 dpi) -> Windows OCR (scripts/ocr.ps1) -> same parser as extract.py
  -> data/manual/<id>.json  (+ printed validation errors to fix by hand)

OCR output is cached in data/ocr/<id>/pNNN.json; page images are deleted after OCR.
Existing manual files are never overwritten unless --force is given.

Usage: python scripts/ocr_scans.py [--force] [--enhance] [substring filters...]
  --enhance  re-render faint scans at 300 dpi with contrast stretch (delete data/ocr/<id> first)
"""
from __future__ import annotations

import json
import re
import subprocess
from difflib import SequenceMatcher
import sys
from pathlib import Path

import pymupdf

sys.path.insert(0, str(Path(__file__).parent))
import extract as X  # noqa: E402

OCR_DIR = X.QUIZ / "data" / "ocr"
TRANSCRIBED = X.QUIZ / "data" / "transcribed"  # optional <id>.questions.txt typed from the page images
DPI = 200
ENHANCE = "--enhance" in sys.argv


def is_scanned(doc) -> bool:
    return sum(len(p.get_text()) for p in doc) < 1000


def ocr_pdf(pdf: Path, eid: str) -> Path:
    d = OCR_DIR / eid
    d.mkdir(parents=True, exist_ok=True)
    doc = pymupdf.open(pdf)
    for i, page in enumerate(doc):
        png, js = d / f"p{i + 1:03d}.png", d / f"p{i + 1:03d}.json"
        if not js.exists() and not png.exists():
            if ENHANCE:
                # faint photocopies: 300 dpi grayscale, stretch contrast, binarise
                from PIL import Image, ImageOps
                pix = page.get_pixmap(dpi=300, colorspace=pymupdf.csGRAY)
                img = Image.frombytes("L", (pix.width, pix.height), pix.samples)
                ImageOps.autocontrast(img, cutoff=2).point(lambda v: 0 if v < 170 else 255).save(png)
            else:
                page.get_pixmap(dpi=DPI).save(png)
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
         str(Path(__file__).parent / "ocr.ps1"), str(d)],
        check=True, stdout=subprocess.DEVNULL,
    )
    for png in d.glob("*.png"):
        png.unlink()
    return d


def ocr_lines(d: Path) -> list[dict]:
    out = []
    for js in sorted(d.glob("p*.json")):
        p = int(js.stem[1:]) - 1
        raw = json.loads(js.read_text(encoding="utf-8-sig") or "[]")
        if isinstance(raw, dict):
            raw = [raw]
        hs = sorted(l["h"] for l in raw) or [21]
        med = hs[len(hs) // 2]
        page_scale = med / 21 if med > 27 else 1.0  # 300-dpi (--enhance) renders have taller text
        raw.sort(key=lambda l: (l["y"], l["x"]))
        # merge OCR fragments sharing a baseline ("9." + stem text) into one visual line
        merged: list[dict] = []
        for l in raw:
            if merged and abs(merged[-1]["y"] - l["y"]) <= max(8, l["h"] * 0.45):
                m = merged[-1]
                parts = sorted([(m["x"], m["t"]), (l["x"], l["t"])])
                m["t"] = " ".join(t for _, t in parts)
                m["x"] = min(m["x"], l["x"])
            else:
                merged.append(dict(l))
        for l in merged:
            t = X.clean(l["t"])
            t = fix_ocr(t)
            if not t or X.is_header(t):
                continue
            out.append({"t": t, "p": p, "y0": l["y"], "y1": l["y"] + l["h"], "ph": 2200, "s": page_scale})
    return out


def fix_ocr(t: str) -> str:
    """Normalise common OCR slips in the structural markers the parser relies on."""
    import re
    t = re.sub(r"^([A-D])[,:;]\s", r"\1. ", t)          # "A, text" -> "A. text"
    t = re.sub(r"^(\d{1,3})[,:;]\s", r"\1. ", t)        # "12, text" -> "12. text"
    t = re.sub(r"^(\d{1,3})\.\s*([A-D])[.,]?$", r"\1. \2", t)  # key "12.A" -> "12. A"
    t = re.sub(r"^SOURCE\s*[;.]\s*", "SOURCE: ", t)
    t = re.sub(r"^([a-d])\.\s", lambda m: f"{m.group(1).upper()}. ", t)  # "c. $2,060" -> "C. $2,060"
    t = re.sub(r"^(\d{1,3})\s+(?=[A-Z\"'(])", r"\1. ", t)  # "13 One way" -> "13. One way"
    if re.match(r"^[A-D]\s+.*\s[B-D][.,:;]\s", t):  # two-column line with "A" missing its period
        t = t[0] + ". " + t[1:].lstrip()
    if re.match(r"^[A-D]\.\s", t):  # "B. $2,000 c. $2,060" -> "B. $2,000 C. $2,060"
        t = re.sub(r"\s([a-dA-D])[.,:;]\s", lambda m: f" {m.group(1).upper()}. ", t)
    return t


def fix_qnum(t: str) -> str:
    """Question-region only: digit misreads in question numbers ("1B Which" -> "18. Which", "21 in" -> "21. in")."""
    m = re.match(r"^([0-9IlOSB]{1,3})[.,]?\s+(?=\S)", t)
    if m and re.search(r"\d", m.group(1)) and not re.match(r"^[A-D]\.", t):
        num = m.group(1).translate(str.maketrans("IlOSB", "11058"))
        return f"{num}. " + t[m.end():]
    return t


# ---------------------------------------------------------------- spelling repair

WORD = re.compile(r"[A-Za-z][A-Za-z:'1]*[A-Za-z]")
CONFUSIONS = [("VV", "W"), ("vv", "w"), ("rn", "m"), ("m", "rn"), ("cl", "d"), ("ii", "u"), ("i", "l"), ("l", "i"),
              ("1", "l"), (":", "i"), ("f", "r"), ("f", "t"), ("t", "f"), ("c", "e"), ("e", "c"), ("n", "u"),
              ("u", "n"), ("h", "b"), ("b", "h"), ("o", "a"), ("a", "o"), ("l", "t"), ("I", "l"), ("l", "I")]
_vocab: dict[str, int] | None = None


def vocab() -> dict[str, int]:
    """Word frequencies from the cleanly text-extracted exams."""
    global _vocab
    if _vocab is None:
        from collections import Counter
        c: Counter = Counter()
        manual = {p.stem for p in X.MANUAL.glob("*.json")}
        for f in (X.OUT / "exams").glob("*.json"):
            if f.stem in manual:
                continue
            ex = json.loads(f.read_text(encoding="utf-8"))
            for q in ex["questions"]:
                txt = " ".join([q["stem"], q["rationale"], *q["choices"].values()])
                c.update(w.lower() for w in re.findall(r"[A-Za-z][A-Za-z']*", txt))
        _vocab = dict(c)
    return _vocab


def candidates(w: str) -> set[str]:
    out = set()
    for a, b in CONFUSIONS:
        i = w.find(a)
        while i >= 0:
            out.add(w[:i] + b + w[i + len(a):])
            i = w.find(a, i + 1)
    return out


def fix_word(w: str) -> str:
    v = vocab()
    if w.lower() in v or len(w) < 3:
        return w
    best, freq = w, 0
    cands = candidates(w)
    for c in list(cands):  # allow two substitutions
        cands |= candidates(c)
    for c in cands:
        f = v.get(c.lower(), 0)
        if f > freq:
            best, freq = c, f
    if best != w and w[0].isupper() and best[0].islower():
        best = best[0].upper() + best[1:]
    return best


def fix_text(s: str) -> str:
    return WORD.sub(lambda m: fix_word(m.group(0)), s)


def repair_question(q: dict) -> None:
    q["stem"] = fix_text(q["stem"])
    q["choices"] = {k: fix_text(v) for k, v in q["choices"].items()}
    if q.get("rationale"):
        q["rationale"] = fix_text(q["rationale"])


KEY_LINE = re.compile(r"^(\d{1,3})\s*[.,]?\s*([A-D])?$")
KEY_LINE_TEXT = re.compile(r"^(\d{1,3})\s*[.,]\s*([A-Da-d])\s+([A-Z$\"'].*)$")  # "34. D No. Joe would..."


def split_key_blocks(lines: list[dict], use_scale: bool = True) -> list[dict]:
    """Split key lines into entries using vertical gaps and SOURCE structure."""
    blocks: list[dict] = []
    cur = None
    prev = None
    for l in lines:
        t = l["t"]
        km = KEY_LINE.match(t) or KEY_LINE_TEXT.match(t)
        is_src = t.upper().startswith("SOURCE")
        new = False
        if km or cur is None:
            new = True
        elif prev and l["p"] == prev["p"] and l["y0"] - prev["y0"] > 55 * (l.get("s", 1) if use_scale else 1) and not is_src:
            new = not (cur["num"] is not None and not cur["body"])
        elif prev and l["p"] != prev["p"] and cur["sources"] and not is_src:
            # page break after a finished entry: new entry unless it looks like a citation continuation
            new = not re.search(r"(Retrieved|https?://|www\.|^\(|^\[|^[a-z])", t)
        if new:
            cur = {"num": None, "ans": None, "body": [], "sources": []}
            blocks.append(cur)
        if km:
            cur["num"] = int(km.group(1))
            cur["ans"] = km.group(2).upper() if km.group(2) else None
            if km.re is KEY_LINE_TEXT:
                cur["body"].append(km.group(3))
        elif is_src:
            cur["sources"].append([re.sub(r"^SOURCE\s*[:;.]?\s*", "", t, flags=re.I)])
        elif cur["sources"]:
            cur["sources"][-1].append(t)
        else:
            cur["body"].append(t)
        prev = l
    blocks = [b for b in blocks if b["body"] or b["sources"]]
    for b in blocks:
        if b["body"]:
            m = re.match(r"^(\d{1,3})\s*[.,]\s*(?:([A-Da-d])\b\.?\s*)?(.*)$", b["body"][0])
            if m and (b["num"] is None or b["num"] == int(m.group(1))):
                b["num"] = int(m.group(1))
                if m.group(2) and not b["ans"]:
                    b["ans"] = m.group(2).upper()
                b["body"][0] = m.group(3)
    # repair splits: every real entry has a SOURCE line
    merged: list[dict] = []
    for b in blocks:
        if merged and not b["body"] and b["sources"] and b["num"] is None:
            merged[-1]["sources"] += b["sources"]          # orphan sources -> previous entry
        elif merged and not merged[-1]["sources"] and b["num"] is None:
            merged[-1]["body"] += b["body"]                 # previous had no sources: same entry
            merged[-1]["sources"] += b["sources"]
        else:
            merged.append(b)
    return merged


def number_blocks(blocks: list[dict], n_questions: int) -> dict[int, dict]:
    """Assign question numbers using explicitly read numbers as anchors."""
    anchors = [i for i, b in enumerate(blocks) if b["num"] is not None]
    # drop anchors that go backwards (misreads)
    good, last = [], 0
    for i in anchors:
        if blocks[i]["num"] > last:
            good.append(i)
            last = blocks[i]["num"]
        else:
            blocks[i]["num"] = None
    out: dict[int, dict] = {}
    bounds = [(-1, 0)] + [(i, blocks[i]["num"]) for i in good] + [(len(blocks), n_questions + 1)]
    for (i0, n0), (i1, n1) in zip(bounds, bounds[1:]):
        if 0 <= i0 < len(blocks):
            out[n0] = blocks[i0]
        between = blocks[i0 + 1:i1]
        need = n1 - n0 - 1
        for k, b in enumerate(between):
            b["num"] = n0 + 1 + k
            if len(between) != need:
                b["misaligned"] = f"{len(between)} key entries found between #{n0} and #{n1}, expected {need}"
            if b["num"] < n1:
                out[b["num"]] = b
    return out


def norm(s: str) -> str:
    return re.sub(r"[^a-z0-9$%]+", " ", s.lower()).strip()


def match_answer(q: dict, rationale: str) -> tuple[str | None, float]:
    r = norm(rationale)
    best, score = None, 0.0
    for letter, text in q["choices"].items():
        c = norm(text)
        if not c:
            continue
        ratio = SequenceMatcher(None, c, r[: len(c) + 3]).ratio()
        if r.startswith(c[: max(8, len(c) - 2)]):
            ratio = max(ratio, 0.99)
        if ratio > score:
            best, score = letter, ratio
    return best, score


def build_key(qs: list[dict], blocks: list[dict]) -> tuple[dict[int, dict], list[str]]:
    notes = []
    numbered = number_blocks(blocks, len(qs))
    key: dict[int, dict] = {}
    agree = disagree = 0
    for q in qs:
        b = numbered.get(q["n"])
        if b is None:
            notes.append(f"Q{q['n']}: CHECK no key entry")
            continue
        rationale = X.join(b["body"])
        sources = [X.join(s) for s in b["sources"]]
        if sources:
            sources[0] = re.sub(r"^([A-Z]{2,3})\s*[:;.]\s*([0-9OIlSo]{3})\b",
                                lambda m: f"{m.group(1)}:{m.group(2).translate(str.maketrans('OoIlS', '00115'))}",
                                sources[0])
        pi = None
        if sources:
            pm = X.PI_RE.match(sources[0])
            if pm:
                pi = {"code": f"{pm.group(1)}:{pm.group(2)}", "area": pm.group(1), "text": X.clean(pm.group(3))}
                sources = sources[1:]
        guess, conf = match_answer(q, rationale)
        ans, check = b["ans"], b.get("misaligned")
        if ans and guess:
            if ans == guess:
                agree += 1
            elif conf >= 0.8:
                disagree += 1
                check = f"OCR key says {ans}, rationale matches {guess} ({conf:.2f})"
                ans = guess
        if not ans:
            ans = guess
            if conf < 0.8:
                check = check or f"low-confidence answer {guess} ({conf:.2f})"
        key[q["n"]] = {"answer": ans, "rationale": rationale, "pi": pi, "sources": sources, "check": check}
        if check:
            notes.append(f"Q{q['n']}: CHECK {check}")
    notes.insert(0, f"key entries {len(blocks)}; matcher vs OCR key letters: {agree} agree, {disagree} disagree")
    return key, notes


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    force = "--force" in sys.argv
    X.MANUAL.mkdir(parents=True, exist_ok=True)
    for pdf in sorted(X.ROOT.glob("*/*/*/*.pdf")):
        if pdf.stem.endswith("_Key") or (args and not any(a.lower() in str(pdf).lower() for a in args)):
            continue
        doc = pymupdf.open(pdf)
        if not is_scanned(doc):
            continue
        meta = X.exam_meta(pdf)
        eid = meta["id"]
        target = X.MANUAL / f"{eid}.json"
        if target.exists() and not force:
            print(f"{eid}: manual file exists, skipping (use --force)")
            continue
        d = ocr_pdf(pdf, eid)
        lines = ocr_lines(d)
        key_page = next((l["p"] for l in lines if l["t"].upper().startswith("SOURCE")), None)
        if key_page is None:
            print(f"{eid}: no key found in OCR text")
            continue
        ks = next(i for i, l in enumerate(lines) if l["p"] == key_page)
        qlines = [dict(l, t=fix_qnum(l["t"])) for l in lines[:ks]]
        typed = TRANSCRIBED / f"{eid}.questions.txt"
        if typed.exists():  # hand-transcribed question pages replace the OCR text
            qlines = [{"t": X.clean(t), "p": 0, "y0": i * 30, "y1": i * 30 + 20, "ph": 2200}
                      for i, t in enumerate(typed.read_text(encoding="utf-8").splitlines()) if t.strip()]
        qs = X.parse_questions(qlines, lenient=True)
        for q in qs:
            repair_question(q)
        # try gap thresholds with and without dpi scaling; keep the split that best fits the questions
        best = None
        for use_scale in (True, False):
            blocks = split_key_blocks(lines[ks:], use_scale)
            k_, n_ = build_key(qs, blocks)
            score = (len(k_), -abs(len(blocks) - len(qs)), -sum("CHECK" in n for n in n_))
            if best is None or score > best[0]:
                best = (score, k_, n_)
        _, key, notes = best
        for q in qs:
            k = key.get(q["n"])
            if k:
                q.update({"answer": k["answer"], "rationale": k["rationale"], "pi": k["pi"], "sources": k["sources"]})
                q["rationale"] = fix_text(q["rationale"])
                if k.get("check"):
                    q["_check"] = k["check"]
            for f in ("p", "y0", "pEnd", "yEnd", "ph", "pA", "yA"):
                q.pop(f, None)
        errs = X.validate(qs) + notes
        if len(key) != len(qs):
            errs.insert(0, f"{len(qs)} questions vs {len(key)} key entries")
        exam = {"_source": "OCR draft — verify against the PDF", "questions": qs}
        target.write_text(json.dumps(exam, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"{eid}: {len(qs)} Q, {len(key)} keys, {len(errs)} problems")
        for e in errs[:30]:
            print("   ", e)


if __name__ == "__main__":
    main()
