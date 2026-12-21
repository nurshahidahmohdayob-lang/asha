/* ═════════════════ Scheme of Work editor ════════════════════════════════
   A term at a glance, in the school's own layout: one row per week with
   Topic, Subtopic, Outline of Learning Content, Suggested Resources and
   Remark. The dates and the holiday remarks come from the school calendar,
   so a teacher only writes what is theirs to write.

   The school has a form per key stage (KS1 & KS2, KS3, KS4), each in a
   normal layout and a language layout whose outline is split into
   Listening/Speaking, Reading, Writing and Language Focus/Grammar. The
   stage follows the year; a language subject starts on the language layout.

   Under each week's outline, Suggest fills the rest of the row from the topic
   (keeping anything already written) and Regenerate offers a different take.
   Both only ever change the screen — the teacher edits before saving.

   Upload takes the scheme a teacher already has (Word, PDF, Excel, a web
   page) and pours it into this template: their words, the school's dates.

   Saved as one of the teacher's projects (category "scheme-of-work"), so it
   sits with their other work, and downloads as the same self-contained page
   the Digital Literacy scheme uses. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronLeft,
  Download,
  FilePlus2,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  Table2,
  Check,
  Upload,
  X,
  Send,
  ExternalLink,
  AlertCircle,
} from "lucide-react";
import { importSchemeOfWork, suggestSchemeWeek } from "../services/geminiService";
import SchemeGuide from "./SchemeGuide";
import {
  fitIntoTemplate,
  importedTemplate,
  readSchemeFile,
  SCHEME_UPLOAD_ACCEPT,
  type ImportedScheme,
} from "../lib/schemeImport";
import {
  blankSchemeRows,
  buildSchemeHtml,
  isLanguageSubject,
  KEY_STAGES,
  LANGUAGE_STRANDS,
  lessonPlanIdIn,
  lessonPlanLink,
  newScheme,
  planLinksIn,
  restageRemarks,
  rowHasOutline,
  rowOutlineText,
  SCHEME_TEMPLATES,
  schemeStage,
  schemeTemplate,
  schemeTitle,
  SCHEME_STATUS_LABEL,
  stageForYear,
  stageLabel,
  termHasCalendar,
  yearsForStage,
  type KeyStage,
  type Scheme,
  type SchemeRow,
  type SchemeStatus,
  type SchemeTemplate,
} from "../lib/schemeOfWork";

type Props = {
  store: {
    put: (table: string, id: string, data: Record<string, any>) => Promise<any>;
    remove: (table: string, id: string) => Promise<any>;
  };
  userId: string;
  teacherName: string;
  folderId?: string | null;
  /** The teacher's saved schemes, newest first. */
  saved: any[];
  /** A scheme to open on arrival, e.g. from the saved-work list. */
  openId?: string | null;
  defaultSubject?: string;
  defaultYearGroup?: string;
  /** The school's subject list, grouped by stage, for the Subject choice. */
  subjectGroups: { group: string; subjects: string[] }[];
  /** Open one of the teacher's lesson plans in the suite. */
  onOpenPlan: (id: string) => void;
  /** Draft a lesson plan from one week of the scheme and open it. `linkBack`
   *  writes the new plan into that week's Lesson Plan cell and saves the
   *  scheme, returning the scheme's id. */
  onCreatePlan: (week: SchemeWeekForPlan, linkBack: (planId: string, title: string) => Promise<string | null>) => Promise<void>;
  /** Told about every save, so a scheme reopened straight away is current. */
  onSaved?: (record: any) => void;
  onBack: () => void;
};

type Review = { comment?: string; by?: string; at?: number };

export type SchemeWeekForPlan = {
  schemeId: string | null;
  subject: string;
  yearGroup: string;
  term: number;
  academicYear: string;
  week: string;
  date: string;
  topic: string;
  subtopic: string;
  outline: string;
  resources: string;
};

/** Stage group for a year: Years 1–6 Primary, 7–9 Lower Secondary, 10+ IGCSE. */
const groupForYear = (yearGroup: string, groups: { group: string }[]) => {
  const n = Number(/(\d{1,2})/.exec(yearGroup || "")?.[1] || 0);
  if (!n) return null;
  const want = n <= 6 ? /primary/i : n <= 9 ? /lower secondary/i : /igcse|upper/i;
  return groups.find((g) => want.test(g.group))?.group || null;
};

const isRowEmpty = (r: SchemeRow) =>
  !r.note &&
  ![r.topic, r.subtopic, r.outline, r.resources, ...LANGUAGE_STRANDS.map(({ key }) => r[key] || "")].some((v) =>
    v.trim(),
  );

const newId = () => `sow_${Math.random().toString(36).slice(2, 12)}`;

/** A table cell that grows with what is in it. A fixed number of rows hid
 *  the end of a long outline behind a scrollbar nobody noticed, so a week
 *  looked shorter than it was. */
function Cell({
  value,
  onChange,
  placeholder,
  className,
  minRows = 2,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  minRows?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      value={value}
      rows={minRows}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      className={className + " overflow-hidden"}
    />
  );
}

/** The week's lesson plans: one button that writes a plan from the scheme.
 *  Once there are plans, the cell lists them by name ("Title - <suite link>"
 *  per line) and each opens its plan. The list follows the teacher's plans on
 *  its own — a renamed plan shows its new name, a plan made in Lesson Design
 *  for this week joins it — and × takes one off this week for good. A link
 *  pasted into an older scheme still shows, with Open. */
function LessonPlanCell({
  value,
  onRemove,
  onOpenPlan,
  onCreate,
  canCreate,
  creating,
}: {
  value: string;
  /** Take one line off this week (the plan's id when it is a suite plan). */
  onRemove: (line: string, planId: string | null) => void;
  onOpenPlan: (id: string) => void;
  /** Write this week's lesson plan from the scheme. */
  onCreate: () => void;
  /** False until the week has a topic to plan from. */
  canCreate: boolean;
  creating: boolean;
}) {
  const links = planLinksIn(value);
  if (links.length) {
    return (
      <div className="space-y-1">
        {links.map((l, k) => (
          <div
            key={`${k}-${l.line}`}
            className="flex items-start gap-1.5 rounded-lg bg-[#F0FDF4] border border-[#D1FAE5] px-2 py-1.5"
          >
            {l.id || l.url ? (
              <button
                type="button"
                onClick={() => (l.id ? onOpenPlan(l.id) : window.open(l.url!, "_blank", "noopener"))}
                title={l.id ? "Open this lesson plan" : l.url!}
                className="flex-1 text-left text-[11px] font-bold text-[#047857] hover:underline inline-flex items-start gap-1 break-words min-w-0"
              >
                <ExternalLink size={11} className="mt-0.5 shrink-0" />
                <span className="min-w-0">{l.title || (l.id ? "Lesson plan" : "Open")}</span>
              </button>
            ) : (
              <span className="flex-1 text-[11px] font-semibold text-[#064E3B] break-words min-w-0">{l.line}</span>
            )}
            <button
              type="button"
              onClick={() => onRemove(l.line, l.id)}
              title="Take this lesson plan off this week"
              className="text-[#064E3B]/40 hover:text-red-500 shrink-0"
            >
              <X size={12} />
            </button>
          </div>
        ))}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onCreate}
      disabled={!canCreate || creating}
      title={
        canCreate
          ? "Write this week's lesson plan from the scheme. The AI drafts it and you edit anything you want to change."
          : "Write this week's topic first"
      }
      className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#047857] hover:bg-[#065F46] disabled:bg-[#F3F4F6] disabled:text-[#9CA3AF] disabled:shadow-none disabled:cursor-not-allowed text-white text-[11px] font-black px-2 py-2 shadow-sm"
    >
      {creating ? <Loader2 size={12} className="animate-spin" /> : <Sparkles size={12} />}
      {creating ? "Writing…" : "Create lesson plan"}
    </button>
  );
}

export default function SchemeOfWork({
  store,
  userId,
  teacherName,
  folderId,
  saved,
  openId,
  defaultSubject,
  defaultYearGroup,
  subjectGroups,
  onOpenPlan,
  onCreatePlan,
  onSaved,
  onBack,
}: Props) {
  const fresh = () =>
    newScheme({ subject: defaultSubject || "", yearGroup: defaultYearGroup || "" });

  const [id, setId] = useState<string | null>(openId || null);
  const [scheme, setScheme] = useState<Scheme>(() => {
    const found = openId && saved.find((p) => p.id === openId)?.content?.scheme;
    return found ? (found as Scheme) : fresh();
  });
  /* Checking: Draft → Submitted → Approved, or back with Changes requested.
     Lives on the saved project beside the scheme. */
  const openRecord = openId ? saved.find((p) => p.id === openId) : null;
  const [status, setStatus] = useState<SchemeStatus>(
    (openRecord?.status as SchemeStatus) || "draft",
  );
  const [review, setReview] = useState<Review | null>(openRecord?.review || null);
  const [submittedAt, setSubmittedAt] = useState<number | null>(openRecord?.submittedAt || null);
  /** Which row is waiting on the AI: "3" for row 3, "all" for Suggest all. */
  const [busy, setBusy] = useState<string | null>(null);
  const [allProgress, setAllProgress] = useState("");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");
  /** What the last upload did, shown above the sheet until dismissed. */
  const [uploadNote, setUploadNote] = useState("");
  const [guideOpen, setGuideOpen] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dirty = useRef(false);

  // Opening a different saved scheme from outside (the saved-work list).
  useEffect(() => {
    if (!openId || openId === id) return;
    const rec = saved.find((p) => p.id === openId);
    if (rec?.content?.scheme) {
      setId(openId);
      setScheme(rec.content.scheme as Scheme);
      loadChecking(rec);
      dirty.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  /* Saved quietly a moment after the last change. A scheme is a term's work
     typed over several sittings, and a Save button forgotten once loses it.
     Nothing is written until the teacher has actually changed something, so
     opening the page never leaves an empty scheme behind. */
  const save = async (
    next: {
      status?: SchemeStatus;
      submittedAt?: number | null;
      review?: Review | null;
      /** A scheme newer than the last render, for a save that cannot wait. */
      scheme?: Scheme;
    } = {},
  ) => {
    const sch = next.scheme || scheme;
    const docId = id || newId();
    if (!id) setId(docId);
    setSaveState("saving");
    const st = next.status ?? status;
    try {
      const record = {
        id: docId,
        userId,
        folderId: folderId || null,
        timestamp: Date.now(),
        title: schemeTitle(sch),
        category: "scheme-of-work",
        status: st,
        teacherName,
        submittedAt: next.submittedAt !== undefined ? next.submittedAt : submittedAt,
        review: next.review !== undefined ? next.review : review,
        // What the admin list shows and filters on, without opening the scheme.
        subject: sch.subject,
        yearGroup: sch.yearGroup,
        term: sch.term,
        stage: schemeStage(sch),
        template: schemeTemplate(sch),
        content: { scheme: sch, lessonTitle: schemeTitle(sch) },
      };
      await store.put("projects", docId, record);
      onSaved?.(record);
      dirty.current = false;
      setSaveState("saved");
      return docId;
    } catch (err) {
      console.error("Could not save the scheme:", err);
      setSaveState("error");
      return false;
    }
  };

  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => save(), 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scheme, status]);

  const loadChecking = (rec: any) => {
    setStatus((rec?.status as SchemeStatus) || "draft");
    setReview(rec?.review || null);
    setSubmittedAt(rec?.submittedAt || null);
  };

  // The admin's decision arrives through the saved list; show it as soon as
  // it lands, unless the teacher is mid-edit (their save would carry it on).
  const liveRecord = id ? saved.find((p) => p.id === id) : null;
  useEffect(() => {
    if (!liveRecord || dirty.current) return;
    if (liveRecord.status && liveRecord.status !== status) loadChecking(liveRecord);
    else if (JSON.stringify(liveRecord.review || null) !== JSON.stringify(review))
      setReview(liveRecord.review || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveRecord?.status, liveRecord?.review?.at]);

  /** An approved scheme that is changed goes back for checking — what was
   *  approved is no longer what is there. */
  const touched = () => {
    dirty.current = true;
    if (status === "approved") {
      setStatus("submitted");
      setSubmittedAt(Date.now());
    }
  };

  const edit = (patch: Partial<Scheme>) => {
    touched();
    setScheme((s) => ({ ...s, ...patch }));
  };

  const editRow = (i: number, patch: Partial<SchemeRow>) => {
    touched();
    setScheme((s) => ({
      ...s,
      rows: s.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    }));
  };

  /** Taking a plan off a week. Saved like any change, but the Lesson Plan
   *  column is not what the admin approved, so an approved scheme stays
   *  approved. The plan is remembered so it is not linked back by itself. */
  const removePlanLink = (i: number, line: string, planId: string | null) => {
    dirty.current = true;
    setScheme((s) => ({
      ...s,
      rows: s.rows.map((r, j) =>
        j === i
          ? {
              ...r,
              lessonPlan: planLinksIn(r.lessonPlan || "")
                .filter((l) => l.line !== line)
                .map((l) => l.line)
                .join("\n"),
              lessonPlanUnlinked: planId
                ? Array.from(new Set([...(r.lessonPlanUnlinked || []), planId]))
                : r.lessonPlanUnlinked,
            }
          : r,
      ),
    }));
  };

  /* The Lesson Plan column is kept in step with the teacher's plans by the
     app (a renamed plan, a plan added for a week), which saves the scheme.
     While the scheme is open, take those cells in — only those — so the
     sheet shows them and the next save does not put the old ones back. */
  const liveRows: SchemeRow[] | undefined = liveRecord?.content?.scheme?.rows;
  const liveLinks = JSON.stringify((liveRows || []).map((r) => [r.lessonPlan || "", r.lessonPlanUnlinked || []]));
  useEffect(() => {
    if (!liveRows) return;
    setScheme((s) => {
      if (s.rows.length !== liveRows.length) return s;
      let changed = false;
      const rows = s.rows.map((r, j) => {
        const v = liveRows[j].lessonPlan || "";
        if ((r.lessonPlan || "") === v) return r;
        changed = true;
        return { ...r, lessonPlan: v, lessonPlanUnlinked: liveRows[j].lessonPlanUnlinked };
      });
      return changed ? { ...s, rows } : s;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveLinks]);

  const stage = schemeStage(scheme);
  const tpl = schemeTemplate(scheme);
  const lang = tpl === "language";

  /** A stage brings its own years and its own exam remarks. A year from
   *  another stage is cleared rather than kept wrong. */
  const changeStage = (next: KeyStage) => {
    if (next === stage) return;
    edit({
      stage: next,
      yearGroup: stageForYear(scheme.yearGroup) === next ? scheme.yearGroup : "",
      rows: restageRemarks(scheme.rows, scheme.term, stage, next),
    });
  };

  const changeYear = (yearGroup: string) => {
    const next = stageForYear(yearGroup);
    if (next && next !== stage)
      edit({ yearGroup, stage: next, rows: restageRemarks(scheme.rows, scheme.term, stage, next) });
    else edit({ yearGroup });
  };

  /** Switching layout keeps everything: the other layout's words stay saved
   *  and come back on switching again. Worth saying, since they disappear
   *  from the sheet meanwhile. */
  const changeTemplate = (next: SchemeTemplate) => {
    if (next === tpl) return;
    const hidden = scheme.rows.filter((r) => !r.note && rowHasOutline(r, tpl)).length;
    if (
      hidden &&
      !window.confirm(
        next === "language"
          ? `Switch to the Language layout? The Outline of Learning Content you wrote for ${hidden} week${hidden === 1 ? "" : "s"} is kept, but hidden while the outline is split into Listening/Speaking, Reading, Writing and Language Focus/Grammar. Switch back to Normal to see it again.`
          : `Switch to the Normal layout? What you wrote under Listening/Speaking, Reading, Writing and Language Focus/Grammar for ${hidden} week${hidden === 1 ? "" : "s"} is kept, but hidden while there is one Outline column. Switch back to Language to see it again.`,
      )
    )
      return;
    edit({ template: next });
  };

  /** A language subject starts on the language layout — until the teacher
   *  has written some content, after which the layout is theirs to choose. */
  const changeSubject = (subject: string) => {
    const untouched = !scheme.rows.some(
      (r) => !r.note && (rowHasOutline(r, "normal") || rowHasOutline(r, "language")),
    );
    edit(untouched ? { subject, template: isLanguageSubject(subject) ? "language" : "normal" } : { subject });
  };

  /** Week i's lesson plan, drafted from the scheme and opened for editing.
   *  The plan is linked into the row before the page changes, so coming back
   *  shows the plan's name there and a second click opens it. */
  const createPlan = async (i: number) => {
    const r = scheme.rows[i];
    if (!r || busy) return;
    if (!scheme.subject || !scheme.yearGroup) {
      window.alert("Choose the subject and year group at the top first, so the lesson plan is written for the right class.");
      return;
    }
    setBusy(`plan${i}`);
    try {
      await onCreatePlan(
        {
          schemeId: id,
          subject: scheme.subject,
          yearGroup: scheme.yearGroup,
          term: scheme.term,
          academicYear: scheme.academicYear,
          week: r.week,
          date: r.date,
          topic: r.topic,
          subtopic: r.subtopic,
          outline: rowOutlineText(r, tpl),
          resources: r.resources,
        },
        async (planId, title) => {
          const next: Scheme = {
            ...scheme,
            rows: scheme.rows.map((x, j) =>
              j === i ? { ...x, lessonPlan: `${title} - ${lessonPlanLink(planId)}` } : x,
            ),
          };
          setScheme(next);
          // Linking a plan is not a change to what was approved, so this
          // saves without sending an approved scheme back for checking.
          const savedId = await save({ scheme: next });
          return typeof savedId === "string" ? savedId : null;
        },
      );
    } finally {
      setBusy(null);
    }
  };

  /** Changing term brings that term's calendar. Weeks already written are
   *  worth a question first — swapping the calendar would clear them. */
  const changeTerm = (term: number) => {
    if (term === scheme.term) return;
    if (scheme.rows.some((r) => !isRowEmpty(r) && !r.note)) {
      if (
        !window.confirm(
          `Switch to Term ${term}? The weeks you have written for Term ${scheme.term} will be cleared from this scheme. (Start a new scheme instead to keep both.)`,
        )
      )
        return;
    }
    edit({ term, rows: blankSchemeRows(term, stage) });
  };

  const otherWeeksFor = (i: number) =>
    scheme.rows
      .map((r, j) =>
        j !== i && !r.note && r.topic.trim()
          ? `${r.week}: ${r.topic.trim()}${r.subtopic.trim() ? ` · ${r.subtopic.trim()}` : ""}`
          : "",
      )
      .filter(Boolean);

  const askForRow = async (i: number, mode: "suggest" | "regenerate") => {
    const r = scheme.rows[i];
    const got = await suggestSchemeWeek({
      subject: scheme.subject,
      yearGroup: scheme.yearGroup,
      term: scheme.term,
      theme: "",
      week: r.week,
      date: r.date,
      topic: r.topic,
      subtopic: r.subtopic,
      outline: r.outline,
      resources: r.resources,
      template: tpl,
      stage: stageLabel(stage),
      listening: r.listening,
      reading: r.reading,
      writing: r.writing,
      grammar: r.grammar,
      otherWeeks: otherWeeksFor(i),
      mode,
    });
    editRow(i, {
      subtopic: got.subtopic || r.subtopic,
      resources: got.resources || r.resources,
      ...(lang
        ? Object.fromEntries(LANGUAGE_STRANDS.map(({ key }) => [key, got[key] || r[key] || ""]))
        : { outline: got.outline || r.outline }),
    });
  };

  const suggestRow = async (i: number, mode: "suggest" | "regenerate") => {
    if (!scheme.rows[i].topic.trim()) {
      alert("Type this week's topic first — the ideas are written from it.");
      return;
    }
    setBusy(String(i));
    try {
      await askForRow(i, mode);
    } catch (err: any) {
      alert(err?.message || "The suggestion could not be made. Please try again.");
    } finally {
      setBusy(null);
    }
  };

  /** Every week that has a topic but no outline yet, one after another —
   *  the AI is rate-limited per minute, so firing them all at once is slower. */
  const suggestAll = async () => {
    const todo = scheme.rows
      .map((r, i) => (!r.note && r.topic.trim() && !rowHasOutline(r, tpl) ? i : -1))
      .filter((i) => i >= 0);
    if (!todo.length) {
      alert(
        "Nothing to fill: every week with a topic already has an outline. Type a topic in an empty week, or use Regenerate on a week for a new idea.",
      );
      return;
    }
    setBusy("all");
    const failed: string[] = [];
    for (let n = 0; n < todo.length; n++) {
      setAllProgress(`${n + 1} of ${todo.length}`);
      try {
        await askForRow(todo[n], "suggest");
      } catch {
        failed.push(scheme.rows[todo[n]].week);
      }
    }
    setBusy(null);
    setAllProgress("");
    if (failed.length)
      alert(`These weeks could not be filled — try them again on their own: ${failed.join(", ")}`);
  };

  /** A teacher's own scheme, read and fitted into the template. A file with
   *  a table is read exactly in the browser; anything else goes to the AI to
   *  sort into columns. If this sheet already has work in it, the upload
   *  becomes a new scheme so nothing written here is overwritten. */
  const upload = async (file: File) => {
    setBusy("upload");
    setUploadNote("");
    try {
      const read = await readSchemeFile(file);
      let imported: ImportedScheme;
      let viaAi = false;
      if (read.kind === "table") imported = read.scheme;
      else {
        viaAi = true;
        const got = await importSchemeOfWork({ text: read.text, fileName: file.name });
        const keep = (a?: string, b?: string) => (a && a.trim()) || b || "";
        imported = {
          ...got,
          subject: keep(got.subject, read.meta.subject),
          yearGroup: keep(got.yearGroup, read.meta.yearGroup),
          term: got.term || read.meta.term,
          academicYear: keep(got.academicYear, read.meta.academicYear),
        };
      }
      const { rows, placed } = fitIntoTemplate(imported, scheme);
      if (!placed) {
        alert(
          `No weeks could be found in "${file.name}". Check it is your Scheme of Work, with a row for each week.`,
        );
        return;
      }
      const hadWork = scheme.rows.some((r) => !r.note && !isRowEmpty(r));
      const term = imported.term && [1, 2, 3].includes(imported.term) ? imported.term : scheme.term;
      const yr = /(\d{1,2})/.exec(imported.yearGroup || "")?.[1];
      const yearGroup = yr ? `Year ${Number(yr)}` : hadWork ? fresh().yearGroup : scheme.yearGroup;
      const next: Scheme = {
        ...(hadWork ? fresh() : scheme),
        term,
        stage: stageForYear(yearGroup) || stage,
        // The layout the file was written in, so nothing lands out of sight.
        template: importedTemplate(imported),
        subject: imported.subject || (hadWork ? fresh().subject : scheme.subject),
        yearGroup,
        // Not part of the school's forms; an upload no longer carries it.
        theme: "",
        // Not part of the school's forms; an upload no longer carries it.
        termMaterials: "",
        rows,
      };
      if (hadWork) {
        setId(null);
        loadChecking(null);
      }
      dirty.current = true;
      setScheme(next);
      setUploadNote(
        `Filled ${placed} week${placed === 1 ? "" : "s"} from "${file.name}"${
          viaAi ? " (read by the AI — check the wording)" : ""
        }. The school's dates and holidays are kept.${
          hadWork ? " This is a new scheme; the one you had open is still in My schemes." : ""
        } Check each week, then download.`,
      );
    } catch (err: any) {
      console.error("Could not read the scheme:", err);
      alert(err?.message || "The file could not be read. Please try again.");
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  };

  /** Send the scheme to the admin's Schemes of Work page for checking. */
  const submit = async () => {
    const missing = [
      !scheme.subject.trim() && "the subject",
      !scheme.yearGroup.trim() && "the year",
      !scheme.rows.some((r) => !r.note && r.topic.trim()) && "at least one week's topic",
    ].filter(Boolean);
    if (missing.length) {
      alert(`Before submitting, fill in ${missing.join(", ")}.`);
      return;
    }
    const empty = scheme.rows.filter((r) => !r.note && !r.topic.trim()).length;
    if (
      !window.confirm(
        `Submit "${schemeTitle(scheme)}" for checking?${
          empty ? `\n\n${empty} week${empty === 1 ? " has" : "s have"} no topic yet.` : ""
        }\n\nYou can still edit it afterwards; the admin always sees the latest version.`,
      )
    )
      return;
    setBusy("submit");
    const at = Date.now();
    const ok = await save({ status: "submitted", submittedAt: at, review: review });
    setBusy(null);
    if (ok) {
      setStatus("submitted");
      setSubmittedAt(at);
    } else alert("The scheme could not be submitted. Check your connection and try again.");
  };

  const download = () => {
    const html = buildSchemeHtml(scheme);
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${schemeTitle(scheme).replace(/[\\/:*?"<>|]+/g, "-")}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const startNew = () => {
    setUploadNote("");
    loadChecking(null);
    setId(null);
    setScheme(fresh());
    dirty.current = false;
    setSaveState("idle");
  };

  const openSaved = (p: any) => {
    if (!p?.content?.scheme) return;
    setId(p.id);
    setScheme(p.content.scheme as Scheme);
    loadChecking(p);
    dirty.current = false;
    setSaveState("idle");
  };

  const deleteCurrent = async () => {
    if (!id) return startNew();
    if (!window.confirm(`Delete "${schemeTitle(scheme)}"? This cannot be undone.`)) return;
    try {
      await store.remove("projects", id);
      startNew();
    } catch (err) {
      console.error(err);
      alert("The scheme could not be deleted. Please try again.");
    }
  };

  /** The class's own stage first, so a Year 3 teacher sees Primary subjects
   *  at the top. */
  const orderedGroups = useMemo(() => {
    const mine = groupForYear(scheme.yearGroup, subjectGroups);
    return mine
      ? [...subjectGroups.filter((g) => g.group === mine), ...subjectGroups.filter((g) => g.group !== mine)]
      : subjectGroups;
  }, [scheme.yearGroup, subjectGroups]);

  const sortedSaved = useMemo(
    () => [...saved].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
    [saved],
  );

  /** Suggest builds on what is written; Regenerate is a different take on
   *  the same topic. Under each week's outline. */
  const suggestButtons = (i: number) => (
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5">
        <button
          type="button"
          onClick={() => suggestRow(i, "suggest")}
          disabled={busy !== null}
          title="Fill the subtopic, outline and resources from this week's topic, keeping anything already written"
          className="inline-flex items-center gap-1 text-[10px] font-black text-[#059669] hover:underline disabled:opacity-50"
        >
          {busy === String(i) ? (
            <Loader2 size={11} className="animate-spin" />
          ) : (
            <Sparkles size={11} />
          )}
          Suggest
        </button>
        <button
          type="button"
          onClick={() => suggestRow(i, "regenerate")}
          disabled={busy !== null}
          title="A different idea for this week, replacing what is there"
          className="inline-flex items-center gap-1 text-[10px] font-black text-[#059669] hover:underline disabled:opacity-50"
        >
          <RefreshCw size={11} />
          Regenerate
        </button>
      </div>
  );

  const field =
    "w-full bg-white border-2 border-[#D1FAE5] rounded-xl px-3 py-2 text-sm font-semibold text-[#064E3B] outline-none focus:border-[#059669]";
  const label = "text-[10px] font-black uppercase text-[#7C7A65] tracking-widest";
  const cell =
    "w-full bg-transparent outline-none resize-y text-[12px] leading-relaxed text-[#111827] placeholder:text-gray-300 focus:bg-[#F0FDF4] rounded px-1 -mx-1";

  return (
    <div className="flex-1 flex flex-col bg-[#FDFBF7] overflow-hidden">
      {guideOpen && <SchemeGuide onClose={() => setGuideOpen(false)} />}
      {/* Top bar, as the other tools have it. */}
      <div className="min-h-16 bg-white border-b-2 border-[#D1FAE5] flex flex-wrap items-center justify-between gap-2 px-3 sm:px-6 py-2 z-20 shrink-0">
        <button
          onClick={onBack}
          className="flex items-center gap-2 text-[#064E3B]/60 font-bold hover:text-[#064E3B] transition-colors"
        >
          <ChevronLeft size={18} /> Educator Studio
        </button>
        <div className="flex items-center gap-3">
          <Table2 size={20} className="text-[#059669]" />
          <h2 className="text-lg font-black text-[#064E3B] uppercase tracking-wide">
            Scheme of Work
          </h2>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-[#064E3B]/50 min-w-[90px] justify-end">
          {saveState === "saving" && (
            <>
              <Loader2 size={12} className="animate-spin" /> Saving
            </>
          )}
          {saveState === "saved" && (
            <>
              <Check size={12} className="text-[#059669]" /> Saved
            </>
          )}
          {saveState === "error" && <span className="text-red-600">Not saved</span>}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        <div className={`${lang ? "max-w-[1480px]" : "max-w-[1280px]"} mx-auto p-4 sm:p-6 space-y-5`}>
          {/* Saved schemes + actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={startNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-white text-[#064E3B] border-2 border-[#D1FAE5] hover:border-[#059669] transition-all"
            >
              <FilePlus2 size={16} /> New Scheme
            </button>
            <button
              onClick={() => fileInput.current?.click()}
              disabled={busy !== null}
              title="Upload the scheme of work you already have — Word, PDF, Excel or a web page — and it is put into this template"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-white text-[#064E3B] border-2 border-[#D1FAE5] hover:border-[#059669] disabled:opacity-50 transition-all"
            >
              {busy === "upload" ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Upload size={16} />
              )}
              {busy === "upload" ? "Reading file…" : "Upload Scheme"}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept={SCHEME_UPLOAD_ACCEPT}
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload(f);
              }}
            />
            {sortedSaved.length > 0 && (
              <select
                value={id || ""}
                onChange={(e) => {
                  const p = sortedSaved.find((x) => x.id === e.target.value);
                  if (p) openSaved(p);
                }}
                className="px-3 py-2.5 rounded-xl border-2 border-[#D1FAE5] bg-white text-xs font-bold text-[#064E3B] max-w-[14rem]"
                title="Open one of your saved schemes"
              >
                <option value="">My schemes ({sortedSaved.length})…</option>
                {sortedSaved.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title || "Scheme of Work"}
                  </option>
                ))}
              </select>
            )}
            <button
              onClick={() => setGuideOpen(true)}
              title="How the Scheme of Work works — a short interactive guide"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-[#FEFCE8] text-[#854D0E] border-2 border-[#FDE68A] hover:border-[#EAB308] transition-all"
            >
              <BookOpen size={16} /> Guide
            </button>
            <div className="flex-1" />
            <button
              onClick={suggestAll}
              disabled={busy !== null}
              title="Fill every week that has a topic but no outline yet"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-white text-[#059669] border-2 border-[#D1FAE5] hover:border-[#059669] disabled:opacity-50 transition-all"
            >
              {busy === "all" ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Sparkles size={16} />
              )}
              {busy === "all" ? `Suggesting ${allProgress}…` : "Suggest all weeks"}
            </button>
            <button
              onClick={download}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-[#064E3B] text-white hover:bg-[#065F46] transition-all"
              title="Download as an HTML page in the school's layout — print it or save as PDF from there"
            >
              <Download size={16} /> Download HTML
            </button>
            <button
              onClick={submit}
              disabled={busy !== null || status === "submitted"}
              title={
                status === "submitted"
                  ? "Waiting for the admin to check it. Your edits still reach them."
                  : "Send this scheme to the admin for checking"
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-[#BF9A34] text-white hover:bg-[#A8862B] disabled:opacity-60 transition-all"
            >
              {busy === "submit" ? (
                <Loader2 size={16} className="animate-spin" />
              ) : status === "submitted" ? (
                <Check size={16} />
              ) : (
                <Send size={16} />
              )}
              {status === "submitted"
                ? "Submitted"
                : status === "changes_requested" || status === "approved"
                  ? "Resubmit"
                  : "Submit"}
            </button>
            <button
              onClick={deleteCurrent}
              className="p-2.5 rounded-xl border-2 border-[#FEE2E2] text-red-500 hover:bg-red-50 transition-all"
              title={id ? "Delete this scheme" : "Clear this scheme"}
            >
              <Trash2 size={16} />
            </button>
          </div>

          {status !== "draft" && (
            <div
              className={`flex items-start gap-3 rounded-xl border-2 px-4 py-3 text-xs font-semibold ${
                status === "approved"
                  ? "border-[#A7F3D0] bg-[#ECFDF5] text-[#064E3B]"
                  : status === "changes_requested"
                    ? "border-[#FDE68A] bg-[#FFFBEB] text-[#78350F]"
                    : "border-[#E5E7EB] bg-white text-[#064E3B]"
              }`}
            >
              {status === "changes_requested" ? (
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-[#D97706]" />
              ) : (
                <Check size={16} className="mt-0.5 shrink-0 text-[#059669]" />
              )}
              <div className="flex-1 space-y-1">
                <div className="font-black uppercase tracking-wider text-[10px]">
                  {SCHEME_STATUS_LABEL[status]}
                  {status === "submitted" && submittedAt
                    ? ` · ${new Date(submittedAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })} — waiting for checking`
                    : ""}
                  {status !== "submitted" && review?.by ? ` by ${review.by}` : ""}
                  {status !== "submitted" && review?.at
                    ? ` · ${new Date(review.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}`
                    : ""}
                </div>
                {status !== "submitted" && review?.comment && (
                  <p className="whitespace-pre-wrap">{review.comment}</p>
                )}
                {status === "changes_requested" && (
                  <p className="text-[11px] opacity-80">Make the changes, then press Resubmit.</p>
                )}
              </div>
            </div>
          )}

          {uploadNote && (
            <div className="flex items-start gap-3 rounded-xl border-2 border-[#A7F3D0] bg-[#ECFDF5] px-4 py-3 text-xs font-semibold text-[#064E3B]">
              <Check size={16} className="mt-0.5 shrink-0 text-[#059669]" />
              <span className="flex-1">{uploadNote}</span>
              <button
                onClick={() => setUploadNote("")}
                className="text-[#064E3B]/50 hover:text-[#064E3B]"
                title="Dismiss"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* The sheet, laid out like the printed form. */}
          <div className="bg-white rounded-2xl shadow-xl border-2 border-[#D1FAE5] overflow-hidden">
            <div className="p-5 sm:p-7 space-y-4 border-b-2 border-[#F0FDF4]">
              <div className="flex items-start justify-between gap-4">
                <h3 className="text-xl font-black uppercase tracking-wide text-[#0D0D0D]">
                  Scheme of Work
                </h3>
                <div className="text-right">
                  <div className="text-[10px] font-black uppercase tracking-[0.12em]">
                    Academic Year
                  </div>
                  <input
                    value={scheme.academicYear}
                    onChange={(e) => edit({ academicYear: e.target.value })}
                    className="text-sm font-black text-right outline-none w-28 focus:bg-[#F0FDF4] rounded"
                  />
                </div>
              </div>
              {/* Which form: the key stage, then the layout within it. */}
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className={label}>Key Stage</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {KEY_STAGES.map((k) => (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => changeStage(k.id)}
                        className={`py-1.5 px-2 rounded-xl border-2 transition-all text-center ${
                          stage === k.id
                            ? "bg-[#064E3B] text-white border-[#064E3B]"
                            : "bg-white text-[#064E3B]/70 border-[#D1FAE5] hover:border-[#059669]"
                        }`}
                      >
                        <span className="block text-sm font-black">{k.label}</span>
                        <span
                          className={`block text-[10px] font-bold ${stage === k.id ? "text-white/70" : "text-[#064E3B]/45"}`}
                        >
                          {k.years}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1">
                  <div className={label}>Template</div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {SCHEME_TEMPLATES.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => changeTemplate(t.id)}
                        title={t.hint}
                        className={`py-1.5 px-2 rounded-xl border-2 transition-all text-center ${
                          tpl === t.id
                            ? "bg-[#064E3B] text-white border-[#064E3B]"
                            : "bg-white text-[#064E3B]/70 border-[#D1FAE5] hover:border-[#059669]"
                        }`}
                      >
                        <span className="block text-sm font-black">{t.label}</span>
                        <span
                          className={`block text-[10px] font-bold ${tpl === t.id ? "text-white/70" : "text-[#064E3B]/45"}`}
                        >
                          {t.id === "language" ? "4 strands (English, languages)" : "One outline column"}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <div className={label}>Subject</div>
                  <select
                    value={scheme.subject}
                    onChange={(e) => changeSubject(e.target.value)}
                    className={field}
                  >
                    <option value="">Choose your subject…</option>
                    {/* A subject that came from an upload or an older scheme
                        and is not on the list stays choosable. */}
                    {scheme.subject &&
                      !subjectGroups.some((g) => g.subjects.includes(scheme.subject)) && (
                        <option value={scheme.subject}>{scheme.subject}</option>
                      )}
                    {orderedGroups.map((g) => (
                      <optgroup key={g.group} label={g.group}>
                        {g.subjects.map((sub) => (
                          <option key={`${g.group}-${sub}`} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <div className={label}>Year</div>
                  <select
                    value={scheme.yearGroup}
                    onChange={(e) => changeYear(e.target.value)}
                    className={field}
                  >
                    <option value="">Choose the year…</option>
                    {/* An older scheme's year outside the stage stays shown. */}
                    {scheme.yearGroup && !yearsForStage(stage).includes(scheme.yearGroup) && (
                      <option value={scheme.yearGroup}>{scheme.yearGroup}</option>
                    )}
                    {yearsForStage(stage).map((y) => (
                      <option key={y} value={y}>
                        {y}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <div className={label}>Term</div>
                  <div className="flex gap-1.5">
                    {[1, 2, 3].map((t) => (
                      <button
                        key={t}
                        onClick={() => changeTerm(t)}
                        className={`flex-1 py-2 rounded-xl border-2 text-sm font-black transition-all ${
                          scheme.term === t
                            ? "bg-[#064E3B] text-white border-[#064E3B]"
                            : "bg-white text-[#064E3B]/60 border-[#D1FAE5] hover:border-[#059669]"
                        }`}
                      >
                        Term {t}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              {!termHasCalendar(scheme.term) && (
                <p className="text-[11px] font-semibold text-[#7C7A65]">
                  The school has not published Term {scheme.term} dates yet — type them into
                  the Date column.
                </p>
              )}
            </div>

            {/* Fits the page on a laptop or desktop: fixed layout with shares of the
                width rather than pixel widths, so the Remark column is never
                pushed off the right edge. Only a phone-sized screen scrolls. */}
            <div className="overflow-x-auto lg:overflow-x-visible">
              <table
                className={`w-full table-fixed border-collapse ${lang ? "min-w-[1180px]" : "min-w-[960px]"} lg:min-w-0 text-left`}
              >
                {lang ? (
                <thead>
                  {/* The language form: the outline heading over its four
                      strands, in the lighter green the school's sheet uses. */}
                  <tr className="text-[11px] text-white">
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[5%] text-center">
                      Term {scheme.term}
                    </th>
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[8%] text-center">
                      Date
                    </th>
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[9%] text-center">
                      Topic
                    </th>
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[8%] text-center">
                      Subtopic
                    </th>
                    <th colSpan={4} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 text-center">
                      Outline of Learning Content
                    </th>
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[11%] text-center">
                      Suggested Resources
                    </th>
                    <th rowSpan={2} className="bg-[#0A4F29] border border-[#111827] px-1 py-2 w-[12%] text-center">
                      Lesson Plan
                    </th>
                    <th rowSpan={2} className="bg-[#BF9A34] border border-[#111827] px-1 py-2 w-[9%] text-center">
                      Remark
                    </th>
                  </tr>
                  <tr className="text-[11px] text-white">
                    {LANGUAGE_STRANDS.map((st) => (
                      <th
                        key={st.key}
                        className="bg-[#5E8B3F] border border-[#111827] px-1 py-1.5 w-[9.5%] text-center font-semibold leading-tight"
                      >
                        {st.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                ) : (
                <thead>
                  <tr className="text-[11px] text-white">
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[6%] text-center">
                      Term {scheme.term}
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[9%] text-center">
                      Date
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[11%] text-center">
                      Topic
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[11%] text-center">
                      Subtopic
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[22%] text-center">
                      Outline of Learning Content
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[16%] text-center">
                      Suggested Resources
                    </th>
                    <th className="bg-[#0A4F29] border border-[#111827] px-2 py-2 w-[14%] text-center">
                      Lesson Plan
                    </th>
                    <th className="bg-[#BF9A34] border border-[#111827] px-2 py-2 w-[11%] text-center">
                      Remark
                    </th>
                  </tr>
                </thead>
                )}
                <tbody className="align-top">
                  {scheme.rows.map((r, i) =>
                    r.note ? (
                      <tr key={i} className="bg-[#E4E4E7]">
                        <td className="bg-[#0A4F29] text-white border border-[#111827] px-2 py-2 text-[11px] font-bold text-center">
                          {r.week}
                        </td>
                        <td className="border border-[#111827] px-2 py-2 text-[12px]">{r.date}</td>
                        <td
                          colSpan={lang ? 8 : 5}
                          className="border border-[#111827] px-2 py-2 text-[12px] font-bold text-[#3F3F46] text-center"
                        >
                          <span className="uppercase">{r.note}</span>
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.remark}
                            onChange={(v) => editRow(i, { remark: v })}
                            minRows={2}
                            className={cell}
                          />
                        </td>
                      </tr>
                    ) : (
                      <tr key={i}>
                        <td className="bg-[#0A4F29] text-white border border-[#111827] px-2 py-2 text-[11px] font-bold text-center whitespace-nowrap">
                          {r.week}
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.date}
                            onChange={(v) => editRow(i, { date: v })}
                            minRows={2}
                            placeholder="d.m.yyyy - d.m.yyyy"
                            className={cell}
                          />
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.topic}
                            onChange={(v) => editRow(i, { topic: v })}
                            minRows={2}
                            placeholder="Type the topic…"
                            className={cell + " font-semibold"}
                          />
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.subtopic}
                            onChange={(v) => editRow(i, { subtopic: v })}
                            minRows={2}
                            className={cell}
                          />
                        </td>
                        {lang ? (
                          LANGUAGE_STRANDS.map((st, k) => (
                            <td key={st.key} className="border border-[#111827] px-2 py-2">
                              <Cell
                                value={r[st.key] || ""}
                                onChange={(v) => editRow(i, { [st.key]: v })}
                                minRows={3}
                                className={cell}
                              />
                              {/* Suggest and Regenerate fill all four strands;
                                  they sit under the first. */}
                              {k === 0 && suggestButtons(i)}
                            </td>
                          ))
                        ) : (
                          <td className="border border-[#111827] px-2 py-2">
                            <Cell
                              value={r.outline}
                              onChange={(v) => editRow(i, { outline: v })}
                              minRows={3}
                              className={cell}
                            />
                            {suggestButtons(i)}
                          </td>
                        )}
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.resources}
                            onChange={(v) => editRow(i, { resources: v })}
                            minRows={3}
                            className={cell}
                          />
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <LessonPlanCell
                            value={r.lessonPlan || ""}
                            onRemove={(line, planId) => removePlanLink(i, line, planId)}
                            onOpenPlan={onOpenPlan}
                            onCreate={() => createPlan(i)}
                            canCreate={!!r.topic.trim()}
                            creating={busy === `plan${i}`}
                          />
                        </td>
                        <td className="border border-[#111827] px-2 py-2">
                          <Cell
                            value={r.remark}
                            onChange={(v) => editRow(i, { remark: v })}
                            minRows={2}
                            className={cell}
                          />
                        </td>
                      </tr>
                    ),
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
