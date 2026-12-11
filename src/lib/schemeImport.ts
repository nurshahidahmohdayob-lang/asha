/* ═════════════════ Scheme of Work — upload ═════════════════════════════
   A teacher's own scheme, in whatever file they keep it, poured into the
   school's template.

   Most schemes are a table — Word, a web page, Excel — and a table can be
   read exactly: find the header row (Topic, Outline, Resources…), then copy
   each week across word for word. Nothing is paraphrased and no AI is
   involved, so what the teacher wrote is what lands in the form. Only a file
   with no table to read (a PDF, plain text, an unusual layout) is handed to
   the AI, as text with its rows and cells still marked.

   Either way the result is fitted into the TEMPLATE: the school's dates,
   holidays and break row stay, and the teacher's weeks go into them. */

import mammoth from "mammoth";
import * as XLSX from "xlsx";
import {
  blankSchemeRows,
  schemeStage,
  type Scheme,
  type SchemeRow,
  type SchemeTemplate,
} from "./schemeOfWork";

export type ImportedRow = {
  week?: string;
  date?: string;
  note?: string;
  topic: string;
  subtopic: string;
  outline: string;
  listening?: string;
  reading?: string;
  writing?: string;
  grammar?: string;
  resources: string;
  lessonPlan?: string;
  remark: string;
};

const STRANDS = ["listening", "reading", "writing", "grammar"] as const;

export type ImportedScheme = {
  subject?: string;
  yearGroup?: string;
  term?: number;
  theme?: string;
  termMaterials?: string;
  academicYear?: string;
  /** "language" when the file splits the outline into the four strands. */
  template?: SchemeTemplate;
  rows: ImportedRow[];
};

/** Language layout if any week came with strands. */
export const importedTemplate = (s: ImportedScheme): SchemeTemplate =>
  s.template || (s.rows.some((r) => STRANDS.some((k) => (r[k] || "").trim())) ? "language" : "normal");

/** What the reader got out of a file: tables it could map, or failing that
 *  the text for the AI to sort out. */
export type ReadScheme =
  | { kind: "table"; scheme: ImportedScheme }
  | { kind: "text"; text: string; meta: Partial<ImportedScheme> };

type GCell = { text: string; span: number };
type Grid = GCell[][];

/* ── Cell text ─────────────────────────────────────────────────────────── */

const BLOCK = new Set([
  "P", "DIV", "LI", "UL", "OL", "TR", "TABLE", "SECTION", "ARTICLE", "HEADER",
  "MAIN", "FOOTER", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE",
]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "BUTTON", "SVG", "IFRAME", "IMG"]);

/** An element's words, with its line breaks kept and every link written as
 *  "words - address" — in Word a resource is a few words with the address
 *  hidden behind them, and the address is the part worth keeping. */
function textOf(node: Node): string {
  if (node.nodeType === 3) return (node.textContent || "").replace(/\s+/g, " ");
  if (node.nodeType !== 1) return "";
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (SKIP.has(tag)) return "";
  if (tag === "BR") return "\n";
  const kids = Array.from(el.childNodes);
  let inner = kids.map(textOf).join("");
  if (tag === "A") {
    const href = (el.getAttribute("href") || "").trim();
    const words = inner.replace(/\s+/g, " ").trim();
    if (/^https?:\/\//i.test(href)) inner = words && words !== href ? `${words} - ${href}` : href;
    // The school's form sets links one under another with CSS, not markup:
    // a link jammed against the words before it, or straight against another
    // element, is a line of its own. A link inside a sentence has spaces.
    const prev = el.previousSibling;
    const jammed =
      prev && (prev.nodeType === 1 || (prev.nodeType === 3 && /\S$/.test(prev.textContent || "")));
    const next = el.nextSibling;
    return `${jammed ? "\n" : ""}${inner}${next && next.nodeType === 1 ? "\n" : ""}`;
  }
  if (tag === "LI") {
    const list = el.parentElement;
    const n = list && list.tagName === "OL" ? Array.from(list.children).indexOf(el) + 1 : 0;
    return `\n${n ? `${n}. ` : "• "}${inner.trim()}\n`;
  }
  if (tag === "TD" || tag === "TH") return `${inner} `;
  if (BLOCK.has(tag) || el.classList?.contains("txt")) return `\n${inner}\n`;
  return inner;
}

const tidy = (s: string) =>
  s
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");

/* ── Tables into grids ─────────────────────────────────────────────────── */

/** A <table> as rows of cells, with merged cells spread out: a topic that
 *  spans three weeks is that topic in each of the three, and a cell across
 *  several columns is noted (it is how a break row is drawn). */
function gridFromTable(table: HTMLTableElement): Grid {
  const grid: Grid = [];
  // Walked by hand rather than table.rows, so a nested table's rows are not
  // mistaken for this one's.
  const kids = (el: Element, tags: string[]) =>
    Array.from(el.children).filter((c) => tags.includes(c.tagName.toUpperCase()));
  const rows = kids(table, ["TR", "THEAD", "TBODY", "TFOOT"]).flatMap((c) =>
    c.tagName.toUpperCase() === "TR" ? [c] : kids(c, ["TR"]),
  );
  rows.forEach((tr, r) => {
    grid[r] = grid[r] || [];
    let c = 0;
    for (const td of kids(tr, ["TD", "TH"])) {
      while (grid[r][c]) c++;
      const text = tidy(textOf(td));
      const cs = Math.max(1, Number(td.getAttribute("colspan")) || 1);
      const rs = Math.max(1, Number(td.getAttribute("rowspan")) || 1);
      for (let dr = 0; dr < rs; dr++) {
        const rr = r + dr;
        grid[rr] = grid[rr] || [];
        for (let dc = 0; dc < cs; dc++) {
          grid[rr][c + dc] = dc === 0 ? { text, span: cs } : { text: "", span: 0 };
        }
      }
      c += cs;
    }
  });
  return grid.map((row) => Array.from(row, (x) => x || { text: "", span: 1 }));
}

function gridsFromSheet(sheet: XLSX.WorkSheet): Grid {
  const ref = sheet["!ref"];
  if (!ref) return [];
  const range = XLSX.utils.decode_range(ref);
  const grid: Grid = [];
  for (let r = range.s.r; r <= range.e.r; r++) {
    const row: GCell[] = [];
    for (let c = range.s.c; c <= range.e.c; c++) {
      const cell: any = sheet[XLSX.utils.encode_cell({ r, c })];
      let text = cell ? String(XLSX.utils.format_cell(cell) ?? "") : "";
      const link = cell?.l?.Target;
      if (link && /^https?:\/\//i.test(link) && !text.includes(link))
        text = text.trim() ? `${text.trim()} - ${link}` : link;
      row.push({ text: tidy(text.replace(/\r/g, "")), span: 1 });
    }
    grid.push(row);
  }
  for (const m of (sheet["!merges"] || []) as XLSX.Range[]) {
    const top = grid[m.s.r - range.s.r]?.[m.s.c - range.s.c];
    if (!top) continue;
    top.span = m.e.c - m.s.c + 1;
    for (let r = m.s.r; r <= m.e.r; r++)
      for (let c = m.s.c; c <= m.e.c; c++) {
        if (r === m.s.r && c === m.s.c) continue;
        const g = grid[r - range.s.r]?.[c - range.s.c];
        if (!g) continue;
        // Down a merge the words repeat (a topic over several weeks); across
        // one they do not.
        if (c === m.s.c) Object.assign(g, { text: top.text, span: top.span });
        else Object.assign(g, { text: "", span: 0 });
      }
  }
  return grid;
}

/* ── Header row → template columns ─────────────────────────────────────── */

type Col =
  | "week"
  | "date"
  | "topic"
  | "subtopic"
  | "outline"
  | "listening"
  | "reading"
  | "writing"
  | "grammar"
  | "resources"
  | "lessonPlan"
  | "remark";

/* A language scheme's second header row, under "Outline of Learning
   Content": the four strands. */
const STRAND_HEADERS: [Col, RegExp][] = [
  ["listening", /listening|speaking|oral|lisan|mendengar/i],
  ["reading", /^\s*reading\b|membaca/i],
  ["writing", /^\s*writing\b|menulis/i],
  ["grammar", /grammar|language\s*focus|tatabahasa/i],
];

// Order matters: Subtopic is tested before Topic, which it contains.
const HEADERS: [Col, RegExp][] = [
  ["lessonPlan", /lesson\s*plan|link\s*to\s*(the\s*)?(lesson|plan)|rancangan\s*pengajaran|\bRPH\b/i],
  ["subtopic", /sub[\s-]*topic|sub[\s-]*tajuk|lesson\s*title|sub[\s-]*unit/i],
  ["date", /\bdates?\b|tarikh/i],
  ["resources", /resource|material|sumber|bahan|\blinks?\b/i],
  ["remark", /remark|\bnotes?\b|catatan|comment/i],
  ["outline", /outline|content|objective|outcome|kandungan|activit|learning|description|assessment|success|vocab|skill/i],
  ["topic", /topic|\bunit\b|tajuk|chapter|strand|\btheme\b/i],
  ["week", /^\s*(term\s*\d*|weeks?|wk|minggu|no\.?)\s*$/i],
];

/** Which of the file's columns feed which template column. Outline,
 *  resources and remark can take several (Objectives + Activities +
 *  Assessment all belong in the outline); a column the template has no
 *  place for goes into the outline under its own heading, so nothing the
 *  teacher wrote is dropped. */
type ColMap = { cols: Map<Col, number[]>; labels: string[] };

function headerMap(row: GCell[]): ColMap | null {
  const labels = row.map((c) => c.text.replace(/\s+/g, " ").trim());
  if (labels.some((t) => t.length > 40)) return null;
  const cols = new Map<Col, number[]>();
  const extras: number[] = [];
  let recognised = 0;
  labels.forEach((t, i) => {
    if (!t) return;
    const hit = HEADERS.find(([, re]) => re.test(t));
    if (!hit) return extras.push(i);
    recognised++;
    const col = hit[0];
    const multi = col === "outline" || col === "resources" || col === "remark" || col === "lessonPlan";
    if (cols.has(col) && !multi) return extras.push(i);
    cols.set(col, [...(cols.get(col) || []), i]);
  });
  if (!(cols.has("topic") || cols.has("outline")) || recognised < 2) return null;
  // Two matches is enough only for short labels — "Plants | Learning about
  // leaves" is a week, not a header.
  if (recognised === 2 && labels.some((t) => t.length > 25)) return null;
  // With no Week column, the first column is read for week numbers instead.
  const rest = cols.has("week") ? extras : extras.filter((i) => i !== 0);
  if (rest.length)
    cols.set("outline", [...(cols.get("outline") || []), ...rest].sort((a, b) => a - b));
  return { cols, labels };
}

// "Week 3", "Wk 3", "Minggu 3", or a cell that is only "3" — never the
// first number of a date.
const WEEK_RE = /^(?:(?:week|wk|w|minggu)\s*\.?\s*(\d{1,2})\b|(\d{1,2})\s*\.?$)/i;
const DATE_RE = /\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4}(?:\s*[-–—to]+\s*\d{1,2}\s*[./-]\s*\d{1,2}\s*[./-]\s*\d{2,4})?/i;
const BREAK_RE = /\b(break|holiday|cuti|vacation|half[\s-]*term)\b/i;

/** A row's words in one line, to spot the header again on a later page. */
const sig = (row: GCell[]) => row.map((c) => c.text.replace(/\s+/g, " ").trim().toLowerCase()).join("|");

const weekLabel = (raw: string): string => {
  const m = WEEK_RE.exec(raw.trim().split("\n")[0].trim());
  return m ? `Week ${Number(m[1] || m[2])}` : "";
};

function rowsFromGrid(grid: Grid, map: ColMap, start: number, header: string): ImportedRow[] {
  const out: ImportedRow[] = [];
  const { cols, labels } = map;
  const at = (row: GCell[], col: Col) =>
    (cols.get(col) || [])
      .map((i, k) => {
        const t = row[i]?.text || "";
        // The first outline column speaks for itself; the others say what
        // they are ("Activities: …").
        return t && col === "outline" && k > 0 && labels[i] ? `${labels[i]}: ${t}` : t;
      })
      .filter(Boolean)
      .join("\n");
  const hasWeek = cols.has("week");
  const aside = new Set([...(cols.get("week") || []), ...(cols.get("date") || []), ...(cols.get("remark") || [])]);
  if (!hasWeek) aside.add(0);

  for (let r = start; r < grid.length; r++) {
    const row = grid[r];
    if (!row || !row.some((c) => c.text)) continue;
    // A header repeated at the top of the next page.
    if (sig(row) === header) continue;

    const weekCell = hasWeek ? at(row, "week") : row[0]?.text || "";
    const dateCell = at(row, "date");
    const week = weekLabel(weekCell) || (hasWeek ? "" : weekLabel(dateCell));
    const date = DATE_RE.exec(dateCell)?.[0] || dateCell || DATE_RE.exec(weekCell)?.[0] || "";

    const content = (["topic", "subtopic", "outline", "resources"] as Col[]).map((c) => at(row, c));
    const strands = Object.fromEntries(STRANDS.map((k) => [k, at(row, k)])) as Record<(typeof STRANDS)[number], string>;
    const filled = row.filter((c, i) => c.text && !aside.has(i));
    // A break: one cell drawn across the content columns, or a row whose
    // only words say holiday.
    const wide = filled.length === 1 && filled[0].span >= 3;
    const onlyText = filled.length === 1 ? filled[0].text : "";
    if (wide || (onlyText && BREAK_RE.test(onlyText) && onlyText.length < 80)) {
      out.push({
        week,
        date,
        note: onlyText.split("\n")[0],
        topic: "",
        subtopic: "",
        outline: "",
        resources: "",
        remark: at(row, "remark"),
      });
      continue;
    }
    if (!week && !content.some(Boolean) && !STRANDS.some((k) => strands[k])) continue;
    out.push({
      week,
      date,
      topic: content[0],
      subtopic: content[1],
      outline: content[2],
      ...strands,
      resources: content[3],
      lessonPlan: at(row, "lessonPlan"),
      remark: at(row, "remark"),
    });
  }
  return mergeSameWeek(out);
}

/** A week written over two table rows (two lessons, or a topic merged down)
 *  is still one week in the template. */
function mergeSameWeek(rows: ImportedRow[]): ImportedRow[] {
  const out: ImportedRow[] = [];
  const join = (a: string, b: string) =>
    !b || a.split("\n").includes(b) || a.includes(b) ? a : a ? `${a}\n${b}` : b;
  for (const r of rows) {
    const prev = out[out.length - 1];
    if (prev && !r.note && !prev.note && r.week && r.week === prev.week) {
      prev.date = prev.date || r.date || "";
      prev.topic = join(prev.topic, r.topic);
      prev.subtopic = join(prev.subtopic, r.subtopic);
      prev.outline = join(prev.outline, r.outline);
      for (const k of STRANDS) prev[k] = join(prev[k] || "", r[k] || "");
      prev.resources = join(prev.resources, r.resources);
      prev.lessonPlan = join(prev.lessonPlan || "", r.lessonPlan || "");
      prev.remark = join(prev.remark, r.remark);
    } else out.push({ ...r });
  }
  return out;
}

/* ── The heading: subject, year, term ──────────────────────────────────── */

const titleCase = (s: string) =>
  s === s.toUpperCase() ? s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : s;

/** Subject, year and term from the words above the table, as the form and
 *  most schemes print them ("YEAR 3", "SUBJECT: Science", "Term 1"). */
export function metaFromText(text: string): Partial<ImportedScheme> {
  const meta: Partial<ImportedScheme> = {};
  // A value ends at the line, the next cell, a wide gap or the next label.
  const line = (re: RegExp) =>
    re
      .exec(text)?.[1]
      ?.split(/\n|\||\s{2,}|\t/)[0]
      .split(/\s+(?=(?:year|term|grade|class|tahun|penggal)\b)/i)[0]
      .trim();
  const subject = line(/\b(?:subject|mata\s*pelajaran)\s*[:\-|]?[ \t]*([^\n]{2,40})/i);
  if (subject && !/^(topic|sub)/i.test(subject)) meta.subject = titleCase(subject);
  const year = /\b(?:year|tahun|grade)\s*[:\-|]?\s*(\d{1,2})\b/i.exec(text)?.[1];
  if (year) meta.yearGroup = `Year ${Number(year)}`;
  const term = /\b(?:term|penggal)\s*[:\-]?\s*([123])\b/i.exec(text)?.[1];
  if (term) meta.term = Number(term);
  const ay = /\b(20\d\d\s*[/–-]\s*20\d\d)\b/.exec(text)?.[1];
  if (ay) meta.academicYear = ay.replace(/\s+/g, "").replace(/[–-]/, "/");
  const theme = line(/\btheme\s*[:\-]\s*([^\n]{2,80})/i);
  if (theme) meta.theme = theme;
  const mats = line(/materials\s+for\s+the\s+term\s*[:\-]?\s*([^\n]{2,200})/i);
  if (mats) meta.termMaterials = mats;
  return meta;
}

/** Every grid that has a scheme's header row, read as weeks. Tables that
 *  continue on the next page without a header reuse the last one's columns. */
function schemeFromGrids(grids: Grid[], aroundText: string): ImportedScheme | null {
  const rows: ImportedRow[] = [];
  let last: { map: ColMap; width: number; header: string } | null = null;
  let termFromHeader: number | undefined;
  for (const grid of grids) {
    let found = -1;
    let map: ColMap | null = null;
    for (let r = 0; r < Math.min(grid.length, 8); r++) {
      map = headerMap(grid[r]);
      if (map) {
        found = r;
        break;
      }
    }
    let start = found + 1;
    if (map && grid[found + 1]) {
      // A language scheme: the strands sit on the next row, under the
      // outline heading. Those columns are theirs, not the outline's.
      const hits = grid[found + 1]
        .map((c, i) => ({ i, col: STRAND_HEADERS.find(([, re]) => re.test(c.text.trim()))?.[0] }))
        .filter((h) => h.col && grid[found + 1][h.i].text.trim().length < 40);
      if (hits.length >= 2) {
        const taken = new Set(hits.map((h) => h.i));
        for (const h of hits) map.cols.set(h.col!, [...(map.cols.get(h.col!) || []), h.i]);
        const left = (map.cols.get("outline") || []).filter((i) => !taken.has(i));
        if (left.length) map.cols.set("outline", left);
        else map.cols.delete("outline");
        start = found + 2;
      }
    }
    if (map) {
      const wk = map.cols.get("week")?.[0];
      const t = wk !== undefined ? /term\s*([123])/i.exec(grid[found][wk].text)?.[1] : undefined;
      if (t) termFromHeader = Number(t);
      last = { map, width: grid[found].length, header: sig(grid[found]) };
      rows.push(...rowsFromGrid(grid, map, start, last.header));
    } else if (last && grid[0]?.length === last.width) {
      rows.push(...rowsFromGrid(grid, last.map, 0, last.header));
    }
  }
  const weeks = rows.filter(
    (r) => !r.note && (r.topic || r.outline || r.subtopic || STRANDS.some((k) => r[k])),
  );
  if (!weeks.length) return null;
  const meta = metaFromText(aroundText);
  return { ...meta, term: termFromHeader || meta.term, rows: mergeSameWeek(rows) };
}

/** A table's text for the AI: one row per line, cells split by " | ". */
const gridText = (grids: Grid[]) =>
  grids
    .map((g) =>
      g
        .map((row) => row.map((c) => c.text.replace(/\n/g, " / ")).join(" | "))
        .filter((l) => l.replace(/[|\s]/g, ""))
        .join("\n"),
    )
    .join("\n\n");

function readHtml(html: string): ReadScheme {
  // Word's conversion is a fragment; give it a body to live in.
  if (!/<body[\s>]/i.test(html)) html = `<!doctype html><html><body>${html}</body></html>`;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script,style,noscript,template,.bar").forEach((n) => n.remove());
  const grids = Array.from(doc.querySelectorAll("table"))
    // A table inside another is read as part of its cell, not again.
    .filter((t) => !t.parentElement?.closest("table"))
    .map((t) => gridFromTable(t as HTMLTableElement));
  const all = tidy(textOf(doc.body));
  const scheme = schemeFromGrids(grids, all);
  if (scheme) return { kind: "table", scheme };
  // No table to read: the text, with what tables there were kept in rows.
  const outside = doc.body.cloneNode(true) as HTMLElement;
  outside.querySelectorAll("table").forEach((t) => t.remove());
  const text = [tidy(textOf(outside)), gridText(grids)].filter(Boolean).join("\n\n");
  return { kind: "text", text, meta: metaFromText(all) };
}

/* ── PDF ───────────────────────────────────────────────────────────────── */

async function pdfText(file: File): Promise<string> {
  const pdfjs: any = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = new URL(
    "pdfjs-dist/build/pdf.worker.min.mjs",
    import.meta.url,
  ).toString();
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    // Runs on one line are kept apart with " | ", so the AI can still tell
    // the columns of a table from words in a sentence.
    let text = "";
    let lastY: number | null = null;
    let lastEnd: number | null = null;
    for (const it of content.items as any[]) {
      if (typeof it.str !== "string") continue;
      const x = it.transform?.[4] ?? 0;
      const y = it.transform?.[5] ?? null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 2) text += "\n";
      else if (lastEnd !== null && x - lastEnd > 12) text += " | ";
      text += it.str;
      if (it.hasEOL) text += "\n";
      lastY = y;
      lastEnd = x + (it.width || 0);
    }
    let links: string[] = [];
    try {
      links = Array.from(
        new Set(
          ((await page.getAnnotations()) as any[])
            .map((a) => a?.url || a?.unsafeUrl || "")
            .filter((u: string) => /^https?:\/\//i.test(u)),
        ),
      );
    } catch {
      /* a page without links still has its words */
    }
    const block = tidy(text) + (links.length ? `\nLINKS ON THIS PAGE: ${links.join(" ")}` : "");
    if (block.trim()) pages.push(`--- Page ${n} ---\n${block}`);
  }
  await pdf.destroy?.();
  return pages.join("\n\n");
}

/* ── Any file ──────────────────────────────────────────────────────────── */

export const SCHEME_UPLOAD_ACCEPT = ".docx,.pdf,.html,.htm,.xlsx,.xls,.csv,.txt";

export async function readSchemeFile(file: File): Promise<ReadScheme> {
  const name = file.name.toLowerCase();
  const ext = name.slice(name.lastIndexOf(".") + 1);

  if (ext === "doc")
    throw new Error(
      "This is an old Word file (.doc). Open it in Word and Save As .docx (or PDF), then upload that.",
    );
  if (ext === "docx") {
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
    return readHtml(value || "");
  }
  if (ext === "html" || ext === "htm" || file.type === "text/html") return readHtml(await file.text());
  if (ext === "xlsx" || ext === "xls" || ext === "csv") {
    const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const grids = wb.SheetNames.map((n) => gridsFromSheet(wb.Sheets[n]));
    // The sheet's name counts as heading — a tab is often called "Term 2".
    const text = wb.SheetNames.map(
      (n, k) => `${n}\n${grids[k].map((r) => r.map((c) => c.text).join(" | ")).join("\n")}`,
    ).join("\n");
    const scheme = schemeFromGrids(grids, text);
    if (scheme) return { kind: "table", scheme };
    return { kind: "text", text: gridText(grids), meta: metaFromText(text) };
  }
  if (ext === "pdf" || file.type === "application/pdf") {
    const text = await pdfText(file);
    if (text.replace(/--- Page \d+ ---/g, "").trim().length < 40)
      throw new Error(
        "This PDF has no text to read — it looks like a scan or a photo. Upload the Word or Excel version instead.",
      );
    return { kind: "text", text, meta: metaFromText(text) };
  }
  if (ext === "txt" || file.type.startsWith("text/")) {
    const text = await file.text();
    return { kind: "text", text, meta: metaFromText(text) };
  }
  throw new Error("Upload a Word (.docx), PDF, Excel, CSV or web page (.html) file.");
}

/* ── Into the template ─────────────────────────────────────────────────── */

/** A remark line that carries its own date ("31.8.2025: Merdeka Day") is a
 *  calendar note from whichever year the file was written, and the template
 *  already has this year's. */
const datedLine = (l: string) => DATE_RE.test(l);

const blank = (r: SchemeRow) =>
  ![r.topic, r.subtopic, r.outline, r.resources, ...STRANDS.map((k) => r[k] || "")].some((v) => v.trim());

/** The teacher's weeks, placed into the term's template. A numbered week
 *  goes to that week; weeks without a number fill the next free week in
 *  order. The school's dates, holidays and break row are kept, and a week
 *  beyond the calendar is added at the end. */
export function fitIntoTemplate(
  imported: ImportedScheme,
  base: Pick<Scheme, "term" | "stage" | "yearGroup">,
): { rows: SchemeRow[]; placed: number } {
  const term = imported.term && [1, 2, 3].includes(imported.term) ? imported.term : base.term;
  // The file's year decides the stage's calendar remarks, else the sheet's.
  const stage = schemeStage(imported.yearGroup ? { yearGroup: imported.yearGroup } : base);
  const rows = blankSchemeRows(term, stage);
  const hasCalendar = rows.some((r) => r.date);
  const findWeek = (label: string) => rows.findIndex((r) => !r.note && r.week === label);
  let cursor = 0;
  let placed = 0;

  for (const src of imported.rows) {
    if (src.note) {
      // The calendar has its own break; without one, the teacher's stays.
      if (!hasCalendar) {
        let i = rows.findIndex((r, j) => j >= cursor && !r.note && blank(r) && !r.date);
        if (i < 0) i = rows.length;
        rows.splice(i, 0, {
          week: "",
          date: src.date || "",
          note: src.note,
          topic: "",
          subtopic: "",
          outline: "",
          resources: "",
          remark: src.remark || "",
        });
        cursor = i + 1;
      }
      continue;
    }
    const srcStrands = STRANDS.map((k) => src[k] || "");
    if (![src.topic, src.subtopic, src.outline, src.resources, src.remark, ...srcStrands].some((v) => v?.trim()))
      continue;

    let i = src.week ? findWeek(src.week) : -1;
    if (i >= 0 && !blank(rows[i])) i = -1;
    if (i < 0) {
      i = rows.findIndex((r, j) => j >= cursor && !r.note && blank(r));
    }
    if (i < 0) {
      const n = rows.filter((r) => !r.note).length + 1;
      rows.push({
        week: src.week || `Week ${n}`,
        date: "",
        topic: "",
        subtopic: "",
        outline: "",
        resources: "",
        remark: "",
      });
      i = rows.length - 1;
    }
    const t = rows[i];
    const theirRemark = (src.remark || "")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !datedLine(l) && !t.remark.includes(l));
    rows[i] = {
      ...t,
      date: t.date || src.date || "",
      topic: src.topic || "",
      subtopic: src.subtopic || "",
      outline: src.outline || "",
      ...Object.fromEntries(STRANDS.map((k) => [k, src[k] || ""])),
      resources: src.resources || "",
      lessonPlan: src.lessonPlan || "",
      remark: [t.remark, ...theirRemark].filter(Boolean).join("\n"),
    };
    cursor = i + 1;
    if ([src.topic, src.subtopic, src.outline, src.resources, ...srcStrands].some((v) => v?.trim())) placed++;
  }
  return { rows, placed };
}
