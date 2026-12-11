/* ═════════════════ Scheme of Work — data, calendar and export ══════════
   A term's plan at a glance: one row per week, in the school's own layout
   (the form Life Competencies already uses). The editor lives in
   components/SchemeOfWork.tsx; this file holds what both the editor and the
   download need, so the screen and the file never disagree. */

import { SCHOOL_LOGO_DATA_URI } from "../constants/schoolLogo";

export type SchemeRow = {
  week: string;
  /** "26.8.2026 - 28.8.2026" — the school's own notation, day first. */
  date: string;
  /** Set on a non-teaching row (a break). The content columns are not used. */
  note?: string;
  topic: string;
  subtopic: string;
  outline: string;
  /* The language layout splits the outline into four strands. Kept beside
     \`outline\` rather than instead of it, so switching layout never loses
     what was written in the other one. */
  listening?: string;
  reading?: string;
  writing?: string;
  grammar?: string;
  resources: string;
  /** The week's lesson plans, one per line, each "Title - https://…/#plan=<id>"
   *  (older schemes may hold a pasted link). Kept in step with the teacher's
   *  plans by syncLessonPlanColumn. */
  lessonPlan?: string;
  /** Plans the teacher took off this week, so they are not linked again. */
  lessonPlanUnlinked?: string[];
  remark: string;
};

/** Where a scheme is in checking. Kept on the saved project, not the scheme,
 *  so the download is the same whatever its state. */
export type SchemeStatus = "draft" | "submitted" | "approved" | "changes_requested";

export const SCHEME_STATUS_LABEL: Record<SchemeStatus, string> = {
  draft: "Draft",
  submitted: "Submitted",
  approved: "Approved",
  changes_requested: "Changes requested",
};

/** A link to one of the teacher's saved lesson plans, opened in the suite. */
export const lessonPlanLink = (id: string, origin = typeof window !== "undefined" ? window.location.origin : "") =>
  `${origin}/#plan=${encodeURIComponent(id)}`;

/** The plan id in a suite link, if the cell holds one. */
export const lessonPlanIdIn = (text: string): string | null => {
  const m = /#plan=([^\s&]+)/.exec(text || "");
  return m ? decodeURIComponent(m[1]) : null;
};

/* ── Key stages and layouts ───────────────────────────────────────────────
   The school keeps a form per key stage, each in two layouts: the normal one
   with a single Outline of Learning Content, and the language one (English
   and the other languages) where the outline is split into Listening/
   Speaking, Reading, Writing and Language Focus/Grammar. The stages differ
   in their years and in the exam remarks the calendar carries. */

export type KeyStage = "ks12" | "ks3" | "ks4";
export type SchemeTemplate = "normal" | "language";

export const KEY_STAGES: { id: KeyStage; label: string; years: string; from: number; to: number }[] = [
  { id: "ks12", label: "KS1 & KS2", years: "Year 1 – Year 6", from: 1, to: 6 },
  { id: "ks3", label: "KS3", years: "Year 7 – Year 9", from: 7, to: 9 },
  { id: "ks4", label: "KS4", years: "Year 10 – Year 11", from: 10, to: 11 },
];

export const SCHEME_TEMPLATES: { id: SchemeTemplate; label: string; hint: string }[] = [
  { id: "normal", label: "Normal", hint: "One Outline of Learning Content column" },
  {
    id: "language",
    label: "Language",
    hint: "Outline split into Listening/Speaking, Reading, Writing and Language Focus/Grammar",
  },
];

export type LanguageStrand = "listening" | "reading" | "writing" | "grammar";

export const LANGUAGE_STRANDS: { key: LanguageStrand; label: string }[] = [
  { key: "listening", label: "Listening/ Speaking" },
  { key: "reading", label: "Reading" },
  { key: "writing", label: "Writing" },
  { key: "grammar", label: "Language Focus/ Grammar" },
];

/** "Year 8" → KS3. Null when the year is not a number the school teaches. */
export const stageForYear = (yearGroup: string): KeyStage | null => {
  const n = Number(/(\d{1,2})/.exec(yearGroup || "")?.[1] || 0);
  if (!n) return null;
  return n <= 6 ? "ks12" : n <= 9 ? "ks3" : "ks4";
};

export const yearsForStage = (stage: KeyStage): string[] => {
  const ks = KEY_STAGES.find((k) => k.id === stage) || KEY_STAGES[0];
  return Array.from({ length: ks.to - ks.from + 1 }, (_, i) => `Year ${ks.from + i}`);
};

export const stageLabel = (stage: KeyStage) => KEY_STAGES.find((k) => k.id === stage)?.label || "";

/** Subjects taught as a language — they start on the language layout. */
export const isLanguageSubject = (subject: string) =>
  /english|bahasa|malay|melayu|mandarin|chinese|tamil|arabic|french|spanish|japanese|korean|german|language|literacy|phonics/i.test(
    subject || "",
  );

/** A scheme's stage: as chosen, else from its year (older schemes have none). */
export const schemeStage = (s: Pick<Scheme, "stage" | "yearGroup">): KeyStage =>
  s.stage || stageForYear(s.yearGroup) || "ks12";

export const schemeTemplate = (s: Pick<Scheme, "template">): SchemeTemplate =>
  s.template === "language" ? "language" : "normal";

/** A week's learning content as one block of text, whichever layout it is
 *  in — for the AI, the lesson plan made from it, and anywhere that reads a
 *  week rather than lays it out. */
export const rowOutlineText = (r: SchemeRow, template: SchemeTemplate): string =>
  template === "language"
    ? LANGUAGE_STRANDS.map(({ key, label }) => {
        const v = String(r[key] || "").trim();
        return v ? `${label}:\n${v}` : "";
      })
        .filter(Boolean)
        .join("\n\n")
    : String(r.outline || "").trim();

/** Whether a week has any learning content in this layout. */
export const rowHasOutline = (r: SchemeRow, template: SchemeTemplate) =>
  template === "language"
    ? LANGUAGE_STRANDS.some(({ key }) => String(r[key] || "").trim())
    : !!String(r.outline || "").trim();

/** One line of a Lesson Plan cell. */
export type PlanLink = { line: string; title: string; id: string | null; url: string | null };

export const planLinksIn = (cell: string): PlanLink[] =>
  String(cell || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => ({
      line,
      url: /https?:\/\/\S+/.exec(line)?.[0] || null,
      id: lessonPlanIdIn(line),
      title: line.replace(/\s*[-–—]?\s*https?:\/\/\S+\s*$/, "").trim(),
    }));

export const planLinkLine = (title: string, id: string) => `${title || "Lesson plan"} - ${lessonPlanLink(id)}`;

/** A teacher's lesson plan, as much of it as the scheme needs to place it. */
export type PlanForScheme = {
  id: string;
  title: string;
  subject: string;
  yearGroup: string;
  term: number;
  /** The term week it is for; 0 when it covers several weeks or none. */
  week: number;
  /** Set on a plan made from a scheme's row: that scheme and week. */
  fromSchemeId?: string;
  fromWeek?: string;
  at: number;
};

/** The scheme's Lesson Plan column brought up to date with the teacher's
 *  plans — and nothing else in the scheme touched:
 *   - a linked plan shows its current title, and a deleted one is dropped;
 *   - a plan for this scheme's subject, year, term and week that is not
 *     linked yet is added to that week (a plan made from this scheme goes to
 *     the week it was made from), unless the teacher took it off that week.
 *  Returns null when nothing changed. */
export function syncLessonPlanColumn(
  s: Scheme,
  schemeId: string,
  plans: PlanForScheme[],
  existingIds: Set<string>,
  same: { subject: (a: string, b: string) => boolean; year: (a: string, b: string) => boolean },
): Scheme | null {
  const byId = new Map(plans.map((p) => [p.id, p]));
  let changed = false;
  let rows = s.rows.map((r) => {
    if (r.note || !r.lessonPlan) return r;
    const lines = planLinksIn(r.lessonPlan).flatMap((l) => {
      if (!l.id) return [l.line];
      if (!existingIds.has(l.id)) return [];
      const p = byId.get(l.id);
      return [p ? planLinkLine(p.title, l.id) : l.line];
    });
    const v = lines.join("\n");
    if (v === r.lessonPlan) return r;
    changed = true;
    return { ...r, lessonPlan: v };
  });

  const linked = new Set(rows.flatMap((r) => planLinksIn(r.lessonPlan || "").map((l) => l.id).filter(Boolean)));
  const weekNo = (r: SchemeRow) => Number(/(\d+)/.exec(r.week || "")?.[1] || 0);
  const ready = !!(s.subject.trim() && s.yearGroup.trim());
  // Oldest first, so a week's plans read in the order they were made.
  for (const p of [...plans].sort((a, b) => a.at - b.at)) {
    if (linked.has(p.id)) continue;
    let i = -1;
    if (p.fromSchemeId) {
      if (p.fromSchemeId !== schemeId) continue;
      i = rows.findIndex((r) => !r.note && r.week === p.fromWeek);
    } else {
      if (!ready || !p.week || p.term !== s.term) continue;
      if (!same.subject(p.subject, s.subject) || !same.year(p.yearGroup, s.yearGroup)) continue;
      i = rows.findIndex((r) => !r.note && weekNo(r) === p.week);
    }
    if (i < 0 || (rows[i].lessonPlanUnlinked || []).includes(p.id)) continue;
    rows = rows.map((x, j) =>
      j === i
        ? { ...x, lessonPlan: [x.lessonPlan || "", planLinkLine(p.title, p.id)].filter((l) => l.trim()).join("\n") }
        : x,
    );
    linked.add(p.id);
    changed = true;
  }
  return changed ? { ...s, rows } : null;
}

export type Scheme = {
  academicYear: string;
  term: number;
  /** KS1 & KS2, KS3 or KS4. Missing on schemes made before stages. */
  stage?: KeyStage;
  /** Normal or language layout. Missing means normal. */
  template?: SchemeTemplate;
  /** "Year 3", as the rest of the app writes a class. */
  yearGroup: string;
  subject: string;
  /** No longer asked for or printed — the school's forms have no theme
   *  line. Kept so older saved schemes still load. */
  theme: string;
  /** No longer asked for or printed — the school's forms have no such line.
   *  Kept so older saved schemes still load. */
  termMaterials: string;
  rows: SchemeRow[];
};

export const SCHEME_ACADEMIC_YEAR = "2026/2027";

const row = (week: string, date: string, extra: Partial<SchemeRow> = {}): SchemeRow => ({
  week,
  date,
  topic: "",
  subtopic: "",
  outline: "",
  resources: "",
  lessonPlan: "",
  remark: "",
  ...extra,
});

/* Term 1, 2026/2027, as published by the school — the same calendar the
   Digital Literacy scheme and the suite's TERM_WEEKS follow. Public holidays
   and exam weeks are already in the Remark column, and the mid-term break is
   a row of its own, as on the printed form. */
const TERM_1_2026: SchemeRow[] = [
  row("Week 1", "26.8.2026 - 28.8.2026", { remark: "25.8.2026: Prophet Muhammad's Birthday" }),
  row("Week 2", "31.8.2026 - 4.9.2026", { remark: "31.8.2026: Merdeka Day" }),
  row("Week 3", "7.9.2026 - 11.9.2026"),
  row("Week 4", "14.9.2026 - 18.9.2026", { remark: "16.9.2026: Malaysia Day" }),
  row("Week 5", "21.9.2026 - 25.9.2026"),
  row("Week 6", "28.9.2026 - 2.10.2026"),
  row("Week 7", "5.10.2026 - 9.10.2026"),
  row("Week 8", "12.10.2026 - 16.10.2026"),
  row("Week 9", "19.10.2026 - 23.10.2026"),
  row("Week 10", "26.10.2026 - 30.10.2026", { remark: "Year 10 & Year 11\nTerm 1 Examination" }),
  row("Week 11", "2.11.2026 - 6.11.2026", { remark: "Primary & Secondary\nTerm 1 Examination" }),
  row("", "9.11.2026 - 13.11.2026", {
    note: "Mid-term Break",
    remark: "9.11.2026: Deepavali (Replacement)",
  }),
  row("Week 12", "16.11.2026 - 20.11.2026"),
  row("Week 13", "23.11.2026 - 27.11.2026"),
  row("Week 14", "30.11.2026 - 4.12.2026"),
  row("Week 15", "7.12.2026 - 11.12.2026"),
];

/* Term 2, 2026/2027 — eight teaching weeks, as on the school's forms. Only
   the Week 6 remark differs by stage: it names that stage's assessment and
   mock exam. The remarks are the forms' own words, with the year they were
   carried over from (2026) brought up to 2027. KS4 uses the KS3 form, so it
   carries the KS3 remark. */
const WEEK_6_KS3 = "15-19.3.2027\nYear 7-8 Continuous Assessment\nYear 9 Mock Exam (Lower Secondary Checkpoint)";
const WEEK_6_TERM_2: Record<KeyStage, string> = {
  ks12: "15-19.3.2027\nYear 1-5 Continuous Assessment\nYear 6 Mock Exam (Primary Checkpoint)",
  ks3: WEEK_6_KS3,
  ks4: WEEK_6_KS3,
};

const term2_2027 = (stage: KeyStage): SchemeRow[] => [
  row("Week 1", "6.1.2027 - 8.1.2027"),
  row("Week 2", "11.1.2027 - 15.1.2027"),
  row("Week 3", "18.1.2027 - 22.1.2027", { remark: "22.1.2027 PH - Thaipusam" }),
  row("Week 4", "25.1.2027 - 29.1.2027"),
  row("Week 5", "1.2.2027 - 5.2.2027"),
  row("", "8.2.2027 - 12.2.2027", {
    note: "Mid-term Break",
    remark: "8-9.2.2027 PH - CNY (Replacement)",
  }),
  row("Week 6", "15.2.2027 - 19.2.2027", { remark: WEEK_6_TERM_2[stage] }),
  row("Week 7", "22.2.2027 - 26.2.2027"),
  row("Week 8", "1.3.2027 - 5.3.2027"),
  row("", "8.3.2027 - 23.3.2027", { note: "End-of-term Break" }),
];

/** Whether the school has published this term's dates yet. */
export const termHasCalendar = (term: number) => term === 1 || term === 2;

/** The rows a new scheme starts with. Term 3 has not been published yet, so
 *  it gets fifteen weeks with the dates left for the teacher. */
export const blankSchemeRows = (term: number, stage: KeyStage = "ks12"): SchemeRow[] =>
  term === 1
    ? TERM_1_2026.map((r) => ({ ...r }))
    : term === 2
      ? term2_2027(stage)
      : Array.from({ length: 15 }, (_, i) => row(`Week ${i + 1}`, ""));

/** The calendar's remarks for another stage, where a row still carries the
 *  old stage's remark untouched. Anything the teacher wrote stays. */
export const restageRemarks = (rows: SchemeRow[], term: number, from: KeyStage, to: KeyStage): SchemeRow[] => {
  if (from === to) return rows;
  const was = blankSchemeRows(term, from);
  const now = blankSchemeRows(term, to);
  return rows.map((r) => {
    const i = was.findIndex((w) => w.date && w.date === r.date && w.week === r.week);
    if (i < 0 || r.remark.trim() !== was[i].remark.trim()) return r;
    return { ...r, remark: now[i]?.remark ?? r.remark };
  });
};

export const newScheme = (opts: Partial<Scheme> = {}): Scheme => {
  const term = opts.term ?? 1;
  const stage = opts.stage || stageForYear(opts.yearGroup || "") || "ks12";
  return {
    academicYear: SCHEME_ACADEMIC_YEAR,
    term,
    stage,
    template: isLanguageSubject(opts.subject || "") ? "language" : "normal",
    yearGroup: "",
    subject: "",
    theme: "",
    termMaterials: "",
    rows: blankSchemeRows(term, stage),
    ...opts,
  };
};

/** "Scheme of Work — Science · Year 4 · Term 1", for the saved card. */
export const schemeTitle = (s: Scheme): string =>
  `Scheme of Work — ${[s.subject || "Untitled", s.yearGroup, `Term ${s.term}`]
    .filter(Boolean)
    .join(" · ")}`;

/* ── Export ───────────────────────────────────────────────────────────────
   Ported from the Digital Literacy scheme export so the two schools' forms
   are one form: crest, academic year, title, YEAR / SUBJECT, the green week
   column and the gold Remark. A self-contained file — it opens anywhere, can
   be emailed or put on SharePoint as-is, and prints A4 landscape. */

const esc = (s: string) =>
  String(s ?? "").replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );

const nl = (s: string) => esc(s).replace(/\n/g, "<br>");

/** A resource line that is a web address becomes a link; the words before it
 *  are its label ("Oak — Plants - https://…"). Anything else stays text. */
const resourcesCell = (raw: string): string =>
  String(raw || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const m = /^(.*?)(?:\s+[-–—:]\s+)?(https?:\/\/\S+)\s*$/.exec(line);
      if (!m) return `<span class="txt">${esc(line)}</span>`;
      const label = m[1].trim() || m[2];
      return `<a href="${esc(m[2])}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
    })
    .join("");

/** "Year 4" → "4"; anything else as written. */
const yearNumber = (yearGroup: string): string =>
  (/(\d+)/.exec(yearGroup || "")?.[1] ?? yearGroup ?? "").toString();

export function buildSchemeHtml(s: Scheme): string {
  const lang = schemeTemplate(s) === "language";
  // Topic, Subtopic, the outline (one column or four), Resources, Lesson Plan.
  const contentCols = lang ? 8 : 5;
  const body = s.rows
    .map((r) => {
      if (r.note) {
        return `<tr class="brk">
        <td class="wk">${esc(r.week)}</td>
        <td>${esc(r.date)}</td>
        <td class="note" colspan="${contentCols}">${esc(r.note)}</td>
        <td>${nl(r.remark)}</td>
      </tr>`;
      }
      const outline = lang
        ? LANGUAGE_STRANDS.map(({ key }) => `<td>${nl(r[key] || "")}</td>`).join("")
        : `<td>${nl(r.outline)}</td>`;
      return `<tr>
        <td class="wk">${esc(r.week)}</td>
        <td>${esc(r.date)}</td>
        <td>${nl(r.topic)}</td>
        <td>${nl(r.subtopic)}</td>
        ${outline}
        <td>${resourcesCell(r.resources)}</td>
        <td>${resourcesCell(r.lessonPlan || "")}</td>
        <td>${nl(r.remark)}</td>
      </tr>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(schemeTitle(s))}</title>
<style>
  *{box-sizing:border-box}
  body{margin:0;padding:24px 16px 40px;background:#F0FDF4;color:#111827;
       font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;
       line-height:1.45}
  .sheet{max-width:1180px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;
         box-shadow:0 18px 40px rgba(6,78,59,.12)}
  header{background:#fff;color:#0D0D0D;padding:18px 28px 14px}
  .top{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}
  .crest{height:46px;width:auto}
  .ay{margin:0;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.12em;
      text-align:right}
  .ayv{margin:1px 0 0;font-size:13px;font-weight:800;text-align:right}
  header h1{margin:14px 0 0;font-size:22px;font-weight:800;text-transform:uppercase;
            letter-spacing:.02em;text-align:center}
  .idrow{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;
         margin-top:12px;font-size:13px}
  .idrow table{width:auto;border-collapse:collapse}
  .idrow td{border:0;padding:0 24px 2px 0;white-space:nowrap}
  .idrow .lbl{font-weight:800}
  header .sub{margin:6px 0 0;font-size:12px;color:#6B7280}
  main{padding:6px 28px 28px}
  table{width:100%;border-collapse:collapse;font-size:11.5px}
  th,td{border:1px solid #111827;padding:7px 8px;text-align:left;vertical-align:top}
  th{background:#0A4F29;color:#fff;font-weight:700;white-space:nowrap;text-align:center}
  th.remark{background:#BF9A34}
  .sheet.wide{max-width:1480px}
  th.strand{background:#5E8B3F;font-weight:600}
  .lang th{white-space:normal}
  td.wk{background:#0A4F29;color:#fff;font-weight:700;white-space:nowrap;text-align:center}
  tr.brk td{background:#E4E4E7}
  tr.brk .note{text-align:center;font-weight:700;color:#3F3F46;text-transform:uppercase}
  a{display:block;margin-top:3px;color:#047857;text-decoration:underline;
    text-underline-offset:2px;overflow-wrap:break-word}
  .txt{display:block}
  .txt + a, a + .txt{margin-top:3px}
  .foot{border-top:1px solid #F3F4F6;margin-top:18px;padding-top:14px;text-align:center;
        font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:.18em;opacity:.35}
  .bar{display:flex;justify-content:center;padding:24px 16px 0}
  .bar button{font:700 13px/1 system-ui,-apple-system,sans-serif;background:#0A4F29;color:#fff;
              border:0;padding:12px 22px;border-radius:999px;cursor:pointer}
  @page{size:A4 landscape;margin:10mm}
  @media print{
    *,*::before,*::after{-webkit-print-color-adjust:exact !important;print-color-adjust:exact !important}
    body{background:#fff;padding:0}
    .sheet{box-shadow:none;max-width:100%;border-radius:0}
    header{padding-top:0}
    a{color:#065F46}
    .bar{display:none}
  }
</style>
</head>
<body>
  <div class="sheet${lang ? " wide" : ""}">
    <header>
      <div class="top">
        <img class="crest" src="${SCHOOL_LOGO_DATA_URI}" alt="Zera International School">
        <div>
          <p class="ay">Academic Year</p>
          <p class="ayv">${esc(s.academicYear)}</p>
        </div>
      </div>
      <h1>Scheme of Work</h1>
      <div class="idrow">
        <table><tr><td class="lbl">YEAR</td><td>${esc(yearNumber(s.yearGroup))}</td></tr>
               <tr><td class="lbl">SUBJECT</td><td>${esc((s.subject || "").toUpperCase())}</td></tr></table>
        <p class="ayv">${esc(s.academicYear)}</p>
      </div>
    </header>
    <main>
      <table${lang ? ' class="lang"' : ""}>
        <thead>
${
  lang
    ? `          <tr>
            <th rowspan="2">Term ${esc(String(s.term))}</th><th rowspan="2">Date</th><th rowspan="2">Topic</th>
            <th rowspan="2">Subtopic</th><th colspan="4">Outline of Learning Content</th>
            <th rowspan="2">Suggested Resources</th><th rowspan="2">Lesson Plan</th>
            <th rowspan="2" class="remark">Remark</th>
          </tr>
          <tr>${LANGUAGE_STRANDS.map(({ label }) => `<th class="strand">${esc(label)}</th>`).join("")}</tr>`
    : `          <tr>
            <th>Term ${esc(String(s.term))}</th><th>Date</th><th>Topic</th><th>Subtopic</th>
            <th>Outline of Learning Content</th><th>Suggested Resources</th><th>Lesson Plan</th>
            <th class="remark">Remark</th>
          </tr>`
}
        </thead>
        <tbody>
${body}
        </tbody>
      </table>
      <div class="foot">Zera International School &bull; Cambridge Aligned Lesson Program</div>
    </main>
  </div>
  <div class="bar"><button onclick="window.print()">🖨️ Print / Save as PDF</button></div>
</body>
</html>`;
}
