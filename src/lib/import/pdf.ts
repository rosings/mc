/*
 * pdf.js helpers: turn pages into visual text lines (as the parser expects) and find
 * the areas of questions that contain figures or tables. The pdf.js module is passed
 * in, so the same code runs in the browser and in Node (for checking the parser).
 */
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import { FIGURE_WORDS, clean, isHeader, type Line, type ParsedQuestion } from "./parse";

type Matrix = number[];
type OpsTable = Record<string, number>;

function mul(m1: Matrix, m2: Matrix): Matrix {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function boxOf(x0: number, y0: number, x1: number, y1: number, m: Matrix): Box {
  const pts = [
    [x0, y0],
    [x1, y0],
    [x0, y1],
    [x1, y1],
  ].map(([x, y]) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]);
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const intersects = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/* ------------------------------------------------------------------ text lines */

interface RawLine {
  t: string;
  x: number;
  x1: number;
  base: number;
  /** font size of the text that started the line */
  h: number;
  y0: number;
  y1: number;
  eol: boolean;
}

const CHOICE_START = /^\s*[A-D]\.(\s|$)/;

async function pageLines(page: PDFPageProxy): Promise<{ t: string; y0: number; y1: number }[]> {
  const vp = page.getViewport({ scale: 1 });
  const tc = await page.getTextContent();
  const raws: RawLine[] = [];
  let cur: RawLine | null = null;
  for (const it of tc.items) {
    if (!("str" in it)) continue;
    const tx = mul(vp.transform, it.transform);
    const h = Math.hypot(tx[2], tx[3]) || it.height || 10;
    const x = tx[4];
    const base = tx[5];
    const w = it.width;
    if (!it.str.trim()) {
      if (cur && it.str) cur.t += " ";
      if (cur && it.hasEOL) cur.eol = true;
      continue;
    }
    // continue the current line when on the same baseline and close by (pymupdf splits
    // widely spaced text into separate lines, and so do we). Smaller text raised or
    // lowered within the line (superscripts like "16th") belongs to that line too.
    const sameBase = cur !== null && Math.abs(cur.base - base) < Math.max(1.5, cur.h * 0.25);
    const script = cur !== null && h < cur.h * 0.85 && base > cur.base - cur.h && base < cur.base + cur.h * 0.4;
    if (cur && !cur.eol && (sameBase || script) && x >= cur.x1 - h && x - cur.x1 < Math.max(h, cur.h) * 1.2) {
      if (x - cur.x1 > h * 0.15 && !/\s$/.test(cur.t) && !/^\s/.test(it.str)) cur.t += " ";
      cur.t += it.str;
      cur.x1 = Math.max(cur.x1, x + w);
      if (sameBase) {
        cur.y0 = Math.min(cur.y0, base - h);
        cur.y1 = Math.max(cur.y1, base + h * 0.22);
      }
    } else {
      cur = { t: it.str, x, x1: x + w, base, h, y0: base - h, y1: base + h * 0.22, eol: false };
      raws.push(cur);
    }
    if (it.hasEOL) cur.eol = true;
  }
  raws.sort((a, b) => Math.round(a.y0 / 3) - Math.round(b.y0 / 3) || a.x - b.x);
  // merge fragments that share a baseline into one visual line unless they look like separate choices
  const merged: { t: string; y0: number; y1: number }[] = [];
  for (const l of raws) {
    if (!l.t.trim()) continue;
    const last = merged[merged.length - 1];
    if (last && Math.abs(last.y0 - l.y0) < 2.5 && !CHOICE_START.test(l.t)) {
      last.t += " " + l.t;
      last.y1 = Math.max(last.y1, l.y1);
    } else merged.push({ t: l.t, y0: l.y0, y1: l.y1 });
  }
  return merged;
}

export async function docLines(doc: PDFDocumentProxy): Promise<Line[]> {
  const out: Line[] = [];
  for (let p = 0; p < doc.numPages; p++) {
    const page = await doc.getPage(p + 1);
    const ph = page.getViewport({ scale: 1 }).height;
    for (const l of await pageLines(page)) {
      const t = clean(l.t);
      if (!t || isHeader(t)) continue;
      out.push({ t, p, y0: l.y0, y1: l.y1, ph });
    }
  }
  return out;
}

/** Plain text of the given pages (for metadata detection). */
export async function pagesText(doc: PDFDocumentProxy, pages: number[]): Promise<string> {
  const parts: string[] = [];
  for (const p of [...new Set(pages)].filter((p) => p >= 0 && p < doc.numPages).sort((a, b) => a - b)) {
    const tc = await (await doc.getPage(p + 1)).getTextContent();
    parts.push(tc.items.map((it) => ("str" in it ? it.str + (it.hasEOL ? "\n" : "") : "")).join(""));
  }
  return parts.join("\n");
}

/* ------------------------------------------------------------------ figures */

async function pageGraphics(page: PDFPageProxy, OPS: OpsTable): Promise<{ images: Box[]; paths: Box[] }> {
  const vp = page.getViewport({ scale: 1 });
  const list = await page.getOperatorList();
  const images: Box[] = [];
  const paths: Box[] = [];
  let ctm: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  const imageOps = new Set(
    ["paintImageXObject", "paintInlineImageXObject", "paintImageMaskXObject", "paintImageXObjectRepeat"].map((k) => OPS[k]),
  );
  for (let i = 0; i < list.fnArray.length; i++) {
    const fn = list.fnArray[i];
    const args = list.argsArray[i] as unknown[];
    if (fn === OPS.save) stack.push(ctm);
    else if (fn === OPS.restore) ctm = stack.pop() ?? ctm;
    else if (fn === OPS.transform) ctm = mul(ctm, args as number[]);
    else if (fn === OPS.paintFormXObjectBegin) {
      stack.push(ctm);
      const m = args?.[0] as Matrix | null;
      if (m && m.length === 6) ctm = mul(ctm, Array.from(m));
    } else if (fn === OPS.paintFormXObjectEnd) ctm = stack.pop() ?? ctm;
    else if (imageOps.has(fn)) images.push(boxOf(0, 0, 1, 1, mul(vp.transform, ctm)));
    else if (fn === OPS.constructPath) {
      if (args?.[0] === OPS.endPath) continue; // clipping path, not drawn
      const mm = args?.[2] as ArrayLike<number> | null | undefined;
      if (mm && mm.length === 4 && [0, 1, 2, 3].every((k) => Number.isFinite(mm[k])))
        paths.push(boxOf(mm[0], mm[1], mm[2], mm[3], mul(vp.transform, ctm)));
    }
  }
  return { images: images.filter((b) => b.x1 - b.x0 > 40 && b.y1 - b.y0 > 25), paths };
}

export interface FigureRegion {
  n: number;
  /** page index */
  p: number;
  box: Box;
}

/** Areas of questions that hold an image, a vector table/chart, or refer to one. */
export async function figureRegions(doc: PDFDocumentProxy, qs: ParsedQuestion[], OPS: OpsTable): Promise<FigureRegion[]> {
  const graphics = new Map<number, { images: Box[]; paths: Box[]; w: number; h: number }>();
  const out: FigureRegion[] = [];
  for (let i = 0; i < qs.length; i++) {
    const q = qs[i];
    let g = graphics.get(q.p);
    if (!g) {
      const page = await doc.getPage(q.p + 1);
      const vp = page.getViewport({ scale: 1 });
      g = { ...(await pageGraphics(page, OPS)), w: vp.width, h: vp.height };
      graphics.set(q.p, g);
    }
    const next = qs[i + 1];
    // line tops (y0) sit a little above the glyphs, so stopping just below them keeps the
    // descenders of the line before
    const yEnd =
      q.pA === q.p && q.yA !== undefined ? q.yA + 1 : next && next.p === q.p ? next.y0 + 1 : g.h - 40;
    const region: Box = { x0: 20, y0: q.y0 - 4, x1: g.w - 20, y1: yEnd };
    if (region.y1 - region.y0 < 10) continue;
    const hasImg = g.images.some((b) => intersects(b, region));
    const draws = g.paths.filter((b) => intersects(b, region) && b.y1 - b.y0 < region.y1 - region.y0);
    if (hasImg || draws.length >= 6 || FIGURE_WORDS.test(q.stem)) out.push({ n: q.n, p: q.p, box: region });
  }
  return out;
}

/** Browser only: renders each region to a PNG data URL. */
export async function renderRegions(doc: PDFDocumentProxy, regions: FigureRegion[], scale = 2): Promise<Map<number, string>> {
  const out = new Map<number, string>();
  const byPage = new Map<number, FigureRegion[]>();
  for (const r of regions) byPage.set(r.p, [...(byPage.get(r.p) ?? []), r]);
  for (const [p, rs] of byPage) {
    const page = await doc.getPage(p + 1);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    // "print" gets its own operator list: the display one cached by pageGraphics() can
    // reference images that were never loaded, which then render blank
    await page.render({ canvas, canvasContext: ctx, viewport: vp, intent: "print" }).promise;
    for (const r of rs) {
      const x = Math.max(0, Math.floor(r.box.x0 * scale));
      const y = Math.max(0, Math.floor(r.box.y0 * scale));
      const w = Math.min(canvas.width - x, Math.ceil((r.box.x1 - r.box.x0) * scale));
      const h = Math.min(canvas.height - y, Math.ceil((r.box.y1 - r.box.y0) * scale));
      if (w <= 0 || h <= 0) continue;
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.getContext("2d")!.drawImage(canvas, x, y, w, h, 0, 0, w, h);
      out.set(r.n, c.toDataURL("image/png"));
    }
    page.cleanup();
  }
  return out;
}
