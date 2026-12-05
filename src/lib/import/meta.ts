/*
 * Guesses an exam's cluster, level, and year from its PDF text and file name.
 * Every guess is shown to the user, who can correct it before saving.
 */

export const CLUSTERS = [
  "Business Management and Administration",
  "Entrepreneurship",
  "Finance",
  "Hospitality & Tourism",
  "Marketing",
  "Personal Financial Literacy",
  "Principles",
] as const;

export const LEVELS = ["Regionals", "Provincials", "ICDC", "Collegiate"] as const;
/** Competition stage for collegiate exams (and the label used in titles). */
export const STAGES = ["Regionals", "Provincials", "ICDC"] as const;

export interface DetectedMeta {
  cluster: string | null;
  level: string | null;
  stage: string | null;
  year: number | null;
  testNumber: string | null;
  /** which signals were used, shown as a hint next to the form */
  notes: string[];
}

const CLUSTER_RES: [string, RegExp][] = [
  ["Business Management and Administration", /business\s+management\s+(and|&|\+)\s+administration/i],
  ["Personal Financial Literacy", /(personal\s+)?financial\s+literacy/i],
  ["Hospitality & Tourism", /hospitality\s*(\+|and|&)\s*tourism/i],
  ["Entrepreneurship", /entrepreneurship\s+(career\s+)?(cluster\s+)?exam|entrepreneurship\s+and\s+small\s+business/i],
  ["Finance", /finance\s+(career\s+)?(cluster\s+)?exam|\bfinance\s+cluster\b/i],
  ["Marketing", /marketing\s+(career\s+)?(cluster\s+)?exam|\bmarketing\s+cluster\b/i],
  ["Principles", /principles\s+of\s+(business|marketing|finance|hospitality|entrepreneurship)|business\s+administration\s+core/i],
];

/** Earliest cluster mention wins (the cover title comes before event lists). */
function findCluster(text: string): string | null {
  let best: { at: number; name: string } | null = null;
  for (const [name, re] of CLUSTER_RES) {
    const m = re.exec(text);
    if (m && (!best || m.index < best.at)) best = { at: m.index, name };
  }
  return best?.name ?? null;
}

/*
 * DECA numbers its exams in one sequence per school year: about seven district
 * (Regionals) exams, then about seven association (Provincials) exams, then the
 * collegiate ones, then (in recent years) ICDC; older ICDC exams carry no test number. The base is the first number
 * of each year's block.
 */
const YEAR_BASE: Record<number, number> = { 2016: 1120, 2017: 1140, 2018: 1160, 2019: 1182, 2020: 1206 };
function yearBase(year: number): number | null {
  if (YEAR_BASE[year]) return YEAR_BASE[year];
  if (year >= 2020) return 1207 + 19 * (year - 2020);
  return null;
}

function levelFromTestNumber(n: number, year: number): { level: string; stage: string | null } | null {
  const base = yearBase(year);
  if (base === null) return null;
  const off = n - base;
  if (off >= -2 && off <= 6) return { level: "Regionals", stage: "Regionals" };
  if (off >= 7 && off <= 14) return { level: "Provincials", stage: "Provincials" };
  if (off >= 15 && off <= 18) return { level: "Collegiate", stage: null };
  if (off >= 19 && off <= 24) return { level: "ICDC", stage: "ICDC" };
  return null;
}

function levelFromName(name: string): { level: string | null; stage: string | null } {
  const s = name.toLowerCase();
  const stage = /icdc|international/.test(s)
    ? "ICDC"
    : /provincial|state|association|\bsclc\b|\bprov\b/.test(s)
      ? "Provincials"
      : /regional|district|\breg\b/.test(s)
        ? "Regionals"
        : null;
  if (/collegiate|college/.test(s)) return { level: "Collegiate", stage };
  return { level: stage, stage };
}

/**
 * @param fileName the uploaded file's name (often "Regionals_2024.pdf" or similar)
 * @param text the text of the first couple of pages plus the last pages
 */
export function detectMeta(fileName: string, text: string): DetectedMeta {
  const notes: string[] = [];
  const flat = text.replace(/\s+/g, " ");

  // year: "2013 HS ICDC" header, else the latest copyright year, else the file name
  let year: number | null = null;
  const hs = /\b((?:19|20)\d\d)\s+HS\b/.exec(flat);
  if (hs) year = Number(hs[1]);
  else {
    const ys = [...flat.matchAll(/(?:Copyright|©|\(c\))\D{0,40}?((?:19|20)\d\d)/gi)].map((m) => Number(m[1]));
    if (ys.length) year = Math.max(...ys);
  }
  const fy = /(?:^|[^0-9])((?:19|20)\d\d)(?:[^0-9]|$)/.exec(fileName);
  if (year === null && fy) {
    year = Number(fy[1]);
    notes.push("year from file name");
  } else if (year !== null) notes.push("year from copyright line");

  const cluster = findCluster(flat) ?? findCluster(fileName.replace(/[_-]+/g, " "));
  if (cluster) notes.push("cluster from cover page");

  const tn = /Test\s+(?:Number\s+)?(\d{3,5})/.exec(flat);
  const testNumber = tn ? tn[1] : null;

  // level: file name first (the user named it), then the test-number sequence, then cover text
  let { level, stage } = levelFromName(fileName);
  if (level) notes.push("level from file name");
  if (!level && testNumber && year) {
    const g = levelFromTestNumber(Number(testNumber), year);
    if (g) {
      level = g.level;
      stage = stage ?? g.stage;
      notes.push(`level from test number ${testNumber}`);
    }
  }
  if (!level) {
    if (/\bHS ICDC\b|International Career Development Conference/i.test(flat)) level = "ICDC";
    else if (/\bcollegiate\b/i.test(flat.slice(0, 1500))) level = "Collegiate";
    else if (!testNumber && /INSTRUCTIONS:\s*This is a timed, comprehensive exam/i.test(flat)) level = "ICDC";
    if (level) {
      stage = stage ?? (level === "Collegiate" ? null : level);
      notes.push("level from cover text");
    }
  }

  return { cluster, level, stage, year, testNumber, notes };
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Title shown in the test list, e.g. "Provincials 2024" or "Collegiate Regionals 2026 (Set 2)". */
export function examTitle(level: string, stage: string, year: number, variant: number): string {
  const head = level === "Collegiate" ? `Collegiate ${stage}` : level;
  return `${head} ${year}` + (variant > 1 ? ` (Set ${variant})` : "");
}
