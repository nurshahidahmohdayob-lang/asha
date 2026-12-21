/* ═════════════════ Schemes of Work — admin checking ═══════════════════════
   Every scheme a teacher has submitted, in one place. The admin opens one,
   sees it exactly as the printed form (the same page the teacher downloads),
   and either approves it or sends it back with a comment. The teacher sees
   the decision on their scheme straight away.

   Schemes stay the teacher's own saved project; checking only moves its
   status (submitted → approved / changes_requested) and adds a review note.
   Drafts are never listed — a scheme is not the admin's until it is sent.

   Like submitted lesson plans, each teacher has their own folder: a tile per
   teacher above the list, named the way the staff directory names them, so
   "shahidah.a" and "Nur Shahidah" are one folder, not two. */

import { Fragment, useEffect, useMemo, useState } from "react";
import SchemeGuide from "./SchemeGuide";
import {
  BookOpen,
  Calendar,
  Check,
  CheckCircle,
  Download,
  Eye,
  FileText,
  Folder as FolderIcon,
  Grid,
  Loader2,
  MessageSquare,
  RotateCcw,
  Search,
  Square,
  Table2,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import {
  buildSchemeHtml,
  lessonPlanIdIn,
  schemeStage,
  schemeTemplate,
  schemeTitle,
  stageLabel,
  SCHEME_STATUS_LABEL,
  type Scheme,
  type SchemeStatus,
} from "../lib/schemeOfWork";

type Folder = { id: string; name: string; names: string[] };

/** The Review Pipeline's own filters and folders, handed over by the app so
 *  this page narrows by exactly the same rules as the lesson plans page. */
export type SchemePipeline = {
  reviewerRole: string;
  /** Every teacher folder from the lesson-plan submissions area. */
  teacherFolders: Folder[];
  sameTeacher: (a?: string, b?: string) => boolean;
  /** Fullest spelling of a teacher's name, as their folder shows it. */
  teacherLabel: (name: string) => string;
  /** The division a teacher (by any spelling of their name) is in. */
  divisionOf: (teacherName: string) => string;
  divisions: string[];
  /** Scope and "My Teachers Only", as for submitted plans. */
  isVisible: (rec: any) => boolean;
  /** Whether a teacher's folder is listed under the same rules. */
  folderVisible: (folder: Folder) => boolean;
  onlyMine: boolean;
  supervised: string[];
  staff: string[];
  setSupervision: (names: string[], onlyMine: boolean) => void;
};

type Props = {
  store: {
    put: (table: string, id: string, data: Record<string, any>) => Promise<any>;
    watch: (
      table: string,
      opts: any,
      onRows: (rows: any[], meta: any) => void,
      onError?: (err: any) => void,
    ) => () => void;
  };
  reviewerName: string;
  pipeline: SchemePipeline;
  /** Open a lesson plan linked in a scheme, in the app's reviewer view. */
  onOpenPlan?: (planId: string) => void;
};

/** The scheme that was open when the reviewer went to read one of its lesson
 *  plans, so coming back to this page opens it again. */
let reopenSchemeId: string | null = null;

type Filter = "all" | "submitted" | "changes_requested" | "approved";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "submitted", label: "To Check" },
  { id: "changes_requested", label: "Needs Fixing" },
  { id: "approved", label: "Approved" },
];

const TERMS = [1, 2, 3];

/** How each stage reads on its chip — the lesson plans pipeline's colours. */
const STAGE: Record<"submitted" | "changes_requested" | "approved", { label: string; chip: string }> = {
  submitted: { label: "To Check", chip: "bg-amber-50 text-amber-700 border-amber-200" },
  changes_requested: { label: "Needs Fixing", chip: "bg-red-50 text-red-600 border-red-200" },
  approved: { label: "Approved", chip: "bg-emerald-50 text-emerald-700 border-emerald-200" },
};

/** "8 Sep 2026, 12:17 pm", as submitted lesson plans are stamped. */
const stamp = (ts?: number | string) => {
  if (!ts) return "";
  const d = new Date(ts);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
};

/** A file or folder name every unzip tool and SharePoint will take. */
const safeName = (raw: string, fallback: string) =>
  String(raw || "")
    .replace(/\s*[•—–]\s*/g, " - ")
    .replace(/[‘’]/g, "'")
    .replace(/[\\/:*?"<>|#%]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120) || fallback;

const chip = (on: boolean) =>
  `px-4 py-2 rounded-xl font-black text-[10px] uppercase tracking-widest border-2 transition-all flex items-center gap-2 ${
    on ? "bg-[#064E3B] text-white border-[#064E3B]" : "bg-white text-[#064E3B]/60 border-[#D1FAE5] hover:border-[#059669]"
  }`;
const chipCount = (on: boolean) =>
  `inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[9px] font-black ${
    on ? "bg-[#FACC15] text-[#064E3B]" : "bg-[#F0FDF4] text-[#064E3B]/60"
  }`;

export default function SchemeReview({ store, reviewerName, pipeline, onOpenPlan }: Props) {
  const P = pipeline;
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [division, setDivision] = useState("");
  const [term, setTerm] = useState(0);
  const [search, setSearch] = useState("");
  /** The teacher folder that is open (its id); null for All Submissions. */
  const [folderId, setFolderId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [zipBusy, setZipBusy] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  /** "<status>:<scheme id>" while that change is being saved. */
  const [busy, setBusy] = useState("");

  useEffect(() => {
    const stop = store.watch(
      "projects",
      { where: [["category", "==", "scheme-of-work"]] },
      (list) => {
        setRows(list.filter((p: any) => p?.status && p.status !== "draft" && p?.content?.scheme));
        setLoading(false);
      },
      (err) => {
        console.error("Schemes of Work: could not load submissions", err);
        setError("The schemes could not be loaded. Refresh to try again.");
        setLoading(false);
      },
    );
    return stop;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Teacher folders: the lesson-plan folders, plus one for any teacher who
     has sent a scheme but never a plan, so nobody's scheme is unfiled. */
  const folders = useMemo<Folder[]>(() => {
    const list: Folder[] = P.teacherFolders.map((f) => ({ ...f, names: [...f.names] }));
    rows.forEach((r) => {
      const n = String(r.teacherName || "").trim();
      if (!n || list.some((f) => f.names.some((x) => P.sameTeacher(x, n)))) return;
      list.push({ id: `scheme_${n.toLowerCase()}`, name: P.teacherLabel(n), names: [n] });
    });
    return list.sort((a, b) => a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [P.teacherFolders, rows]);

  const folderOf = (r: any): Folder | undefined =>
    folders.find((f) => f.names.some((n) => P.sameTeacher(n, r.teacherName)));
  const nameOf = (r: any) => folderOf(r)?.name || P.teacherLabel(String(r?.teacherName || "")) || "Teacher";
  const openFolder = folders.find((f) => f.id === folderId) || null;

  /* Each row of chips counts against the filters above it, so a number says
     what pressing it would give — the same as the lesson plans pipeline. */
  const visible = useMemo(() => rows.filter(P.isVisible), [rows, P]);
  const inFolder = (r: any) => !openFolder || openFolder.names.some((n) => P.sameTeacher(n, r.teacherName));
  const atStatus = (r: any) => filter === "all" || r.status === filter;
  const inDivision = (r: any) => !division || P.divisionOf(r.teacherName) === division;
  const atTerm = (r: any) => !term || Number(r.term ?? r.content?.scheme?.term) === term;

  const statusCount = (f: Filter) =>
    visible.filter(inFolder).filter((r) => f === "all" || r.status === f).length;
  const divisionCounts = P.divisions
    .map((d) => ({
      label: d,
      n: visible.filter(inFolder).filter(atStatus).filter((r) => P.divisionOf(r.teacherName) === d).length,
    }))
    .filter((d) => d.n > 0 || division === d.label);
  const termCounts = TERMS.map((t) => ({
    t,
    n: visible
      .filter(inFolder)
      .filter(atStatus)
      .filter(inDivision)
      .filter((r) => Number(r.term ?? r.content?.scheme?.term) === t).length,
  }));

  /** Under every filter except the folder — what each tile counts. */
  const beforeFolder = visible.filter(atStatus).filter(inDivision).filter(atTerm);
  const tiles = folders
    .filter(P.folderVisible)
    .filter((f) => !division || f.names.some((n) => P.divisionOf(n) === division) || P.divisionOf(f.name) === division)
    .map((f) => ({
      ...f,
      items: beforeFolder.filter((r) => f.names.some((n) => P.sameTeacher(n, r.teacherName))),
    }));

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return beforeFolder
      .filter(inFolder)
      .filter(
        (r) =>
          !q ||
          [nameOf(r), r.teacherName, r.title, r.subject, r.yearGroup].some((v) =>
            String(v || "").toLowerCase().includes(q),
          ),
      )
      .sort((a, b) => (b.submittedAt || b.timestamp || 0) - (a.submittedAt || a.timestamp || 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beforeFolder, search, folderId, folders]);

  const scope = () =>
    [
      filter !== "all" ? FILTERS.find((f) => f.id === filter)?.label : "",
      term ? `Term ${term}` : "",
      division,
    ].filter(Boolean) as string[];

  /** The schemes as HTML, one folder per teacher, ready for SharePoint. */
  const downloadZip = async (list: any[], nameParts: string[], key: string) => {
    if (zipBusy) return;
    if (!list.length) {
      alert("There are no schemes in this view to download.");
      return;
    }
    setZipBusy(key);
    try {
      const { default: JSZip } = await import("jszip");
      const zip = new JSZip();
      const used = new Set<string>();
      for (const r of list) {
        const folder = safeName(nameOf(r), "Teacher");
        const base = safeName(schemeTitle(r.content.scheme), "Scheme of Work");
        let name = `${folder}/${base}.html`;
        for (let n = 2; used.has(name.toLowerCase()); n++) name = `${folder}/${base} (${n}).html`;
        used.add(name.toLowerCase());
        zip.file(name, buildSchemeHtml(r.content.scheme));
      }
      const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${safeName([...nameParts, ...scope(), new Date().toISOString().slice(0, 10)].join(" - "), "Schemes of Work")}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (err: any) {
      console.error("Scheme zip failed:", err);
      alert(`The schemes could not be downloaded:\n\n${err?.message || err}`);
    } finally {
      setZipBusy(null);
    }
  };

  /** The scheme open in the preview, and the one being sent back. */
  const [viewId, setViewId] = useState<string | null>(() => {
    const id = reopenSchemeId;
    reopenSchemeId = null;
    return id;
  });
  const [returnId, setReturnId] = useState<string | null>(null);
  const viewing = rows.find((r) => r.id === viewId) || null;
  const returning = rows.find((r) => r.id === returnId) || null;
  const viewScheme: Scheme | null = viewing?.content?.scheme || null;
  const html = useMemo(() => (viewScheme ? buildSchemeHtml(viewScheme) : ""), [viewScheme]);

  /** Moves a scheme on (or back) and records who did it and when. */
  const setStatus = async (r: any, status: SchemeStatus, note = "") => {
    if (busy) return false;
    setBusy(`${status}:${r.id}`);
    try {
      const { id, updatedAt, ...record } = r;
      await store.put("projects", id, {
        ...record,
        status,
        review: status === "submitted" || status === "draft" ? null : { comment: note.trim(), by: reviewerName, at: Date.now() },
      });
      return true;
    } catch (err) {
      console.error(err);
      alert("The decision could not be saved. Please try again.");
      return false;
    } finally {
      setBusy("");
    }
  };

  const openReturn = (r: any) => {
    setComment(r.status === "changes_requested" ? r.review?.comment || "" : "");
    setReturnId(r.id);
  };
  const sendBack = async () => {
    if (!returning) return;
    if (!comment.trim()) {
      alert("Write what the teacher should change, so they know what to fix.");
      return;
    }
    if (await setStatus(returning, "changes_requested", comment)) {
      setReturnId(null);
      setComment("");
    }
  };
  const undo = (r: any) => {
    if (window.confirm("Undo the approval? The scheme goes back to To Check.")) setStatus(r, "submitted");
  };
  /* A scheme is the teacher's own saved work, not a copy sent to the admin,
     so taking it off this list must not delete it: it goes back to a draft
     the teacher can carry on with and submit again. */
  const takeOff = (r: any) => {
    if (
      window.confirm(
        `Take ${nameOf(r)}'s scheme off this list?\n\nIt is not deleted — it goes back to a draft in the teacher's Scheme of Work, and they can submit it again.`,
      )
    )
      setStatus(r, "draft");
  };

  const downloadOne = (r: any) => {
    const s: Scheme | undefined = r?.content?.scheme;
    if (!s) return;
    const url = URL.createObjectURL(new Blob([buildSchemeHtml(s)], { type: "text/html;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName(`${nameOf(r)} - ${schemeTitle(s)}`, "Scheme of Work")}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const waiting = visible.filter((r) => r.status === "submitted").length;

  return (
    <div className="max-w-[1400px] mx-auto space-y-6 pb-20">
      {guideOpen && <SchemeGuide onClose={() => setGuideOpen(false)} />}
      <div className="bg-white p-5 sm:p-8 rounded-[1.75rem] sm:rounded-[2.5rem] shadow-xl border-b-8 border-black/5 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h3 className="text-3xl font-black text-[#064E3B] flex items-center gap-3">
            <Table2 className="text-[#059669]" /> Schemes of Work
          </h3>
          <p className="text-[#064E3B]/60 font-bold mt-1">
            Check the schemes teachers have submitted ({waiting} waiting)
          </p>
        </div>
        <button
          onClick={() => setGuideOpen(true)}
          title="How the Scheme of Work works — the same guide the teachers have"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl font-black text-xs uppercase tracking-wider bg-[#FEFCE8] text-[#854D0E] border-2 border-[#FDE68A] hover:border-[#EAB308] transition-all"
        >
          <BookOpen size={16} /> Guide
        </button>
      </div>

      {/* Review pipeline: the same filters as submitted lesson plans. */}
      <div className="bg-white rounded-[1.5rem] sm:rounded-[2rem] p-4 sm:p-6 shadow-sm border-2 border-[#D1FAE5] space-y-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h4 className="text-xs font-black uppercase tracking-widest text-[#064E3B]">Review Pipeline</h4>
          <span className="text-[10px] font-bold text-[#064E3B]/40">You review as: {P.reviewerRole}</span>
          <div className="flex flex-wrap items-center gap-2 ml-auto">
            <button
              onClick={() => P.setSupervision(P.supervised, !P.onlyMine)}
              disabled={P.supervised.length === 0}
              title={P.supervised.length === 0 ? "Pick the teachers you supervise first" : "Show only the teachers you supervise"}
              className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border-2 transition-all flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                P.onlyMine ? "bg-[#064E3B] border-[#064E3B] text-white" : "bg-white border-[#D1FAE5] text-[#064E3B]/60 hover:border-[#059669]"
              }`}
            >
              {P.onlyMine ? <Check size={12} /> : <Square size={12} />}
              My Teachers Only
            </button>
            <button
              onClick={() => setPickerOpen((v) => !v)}
              className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border-2 border-[#D1FAE5] bg-white text-[#064E3B]/60 hover:border-[#059669] transition-all flex items-center gap-1.5"
            >
              <Users size={12} />
              Choose Teachers
              {P.supervised.length > 0 && (
                <span className="inline-flex items-center justify-center min-w-[16px] h-[16px] px-1 rounded-full bg-[#FACC15] text-[#064E3B] text-[9px] font-black">
                  {P.supervised.length}
                </span>
              )}
            </button>
            <button
              onClick={() => downloadZip(shown, ["Schemes of Work", ...(openFolder ? [openFolder.name] : [])], "all")}
              disabled={shown.length === 0 || !!zipBusy}
              title="Download the schemes shown below as HTML, in one folder per teacher — ready to upload to SharePoint"
              className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest border-2 border-[#064E3B] bg-[#064E3B] text-white hover:bg-[#059669] hover:border-[#059669] transition-all flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {zipBusy === "all" ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />}
              Download {shown.length} Scheme{shown.length === 1 ? "" : "s"}
            </button>
          </div>
        </div>

        {pickerOpen && (
          <div className="rounded-2xl border-2 border-[#D1FAE5] bg-[#F0FDF4]/40 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-[#064E3B]/50">
                Teachers under your supervision
              </p>
              <button
                onClick={() => P.setSupervision([], P.onlyMine)}
                className="text-[10px] font-black uppercase tracking-wider text-[#064E3B]/40 hover:text-[#064E3B]"
              >
                Clear
              </button>
            </div>
            <div className="flex flex-wrap gap-2 max-h-52 overflow-y-auto custom-scrollbar">
              {P.staff.map((n) => {
                const on = P.supervised.includes(n);
                return (
                  <button
                    key={n}
                    onClick={() =>
                      P.setSupervision(on ? P.supervised.filter((x) => x !== n) : [...P.supervised, n], P.onlyMine)
                    }
                    className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border-2 transition-all ${
                      on ? "bg-[#059669] border-[#059669] text-white" : "bg-white border-[#D1FAE5] text-[#064E3B]/70 hover:border-[#059669]"
                    }`}
                  >
                    {n}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button key={f.id} onClick={() => setFilter(f.id)} className={chip(filter === f.id)}>
              {f.label}
              <span className={chipCount(filter === f.id)}>{statusCount(f.id)}</span>
            </button>
          ))}
        </div>

        {divisionCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[9px] font-black uppercase tracking-widest text-[#064E3B]/35 mr-1">Division</span>
            {divisionCounts.map((d) => {
              const on = division === d.label;
              return (
                <button
                  key={d.label}
                  onClick={() => {
                    setDivision(on ? "" : d.label);
                    // The open folder may belong to the division being left.
                    setFolderId(null);
                  }}
                  className={chip(on)}
                >
                  {d.label}
                  <span className={chipCount(on)}>{d.n}</span>
                </button>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-[9px] font-black uppercase tracking-widest text-[#064E3B]/35 mr-1">Term</span>
          {termCounts.map(({ t, n }) => {
            const on = term === t;
            return (
              <button key={t} onClick={() => setTerm(on ? 0 : t)} className={chip(on)}>
                Term {t}
                <span className={chipCount(on)}>{n}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Teacher folders — one uniform tile each, as on the lesson plans page. */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2 max-h-64 overflow-y-auto custom-scrollbar">
        <button
          onClick={() => setFolderId(null)}
          className={`h-11 w-full px-3 rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-2 border-2 min-w-0 ${
            folderId === null
              ? "bg-[#064E3B] text-white border-[#064E3B] shadow-md"
              : "bg-white text-[#064E3B] border-[#D1FAE5] hover:border-[#059669]"
          }`}
        >
          <Grid size={14} className="shrink-0" />
          <span className="truncate text-left flex-1">All Submissions</span>
        </button>
        {tiles.map((f) => {
          const open = folderId === f.id;
          const n = f.items.length;
          return (
            <div key={f.id} className="relative min-w-0">
              <button
                onClick={() => setFolderId(f.id)}
                title={f.name}
                className={`h-11 w-full pl-3 pr-8 rounded-xl font-black text-[11px] uppercase tracking-wider transition-all flex items-center gap-2 border-2 min-w-0 ${
                  open
                    ? "bg-[#FACC15] text-[#064E3B] border-[#EAB308] shadow-md"
                    : "bg-white text-[#064E3B] border-[#D1FAE5] hover:border-[#059669]"
                }`}
              >
                <User size={14} className="shrink-0" />
                <span className="truncate text-left flex-1">{f.name}</span>
                {n > 0 && (
                  <span
                    className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[9px] font-black shrink-0 ${
                      open ? "bg-[#064E3B] text-white" : "bg-[#F0FDF4] text-[#064E3B] border border-[#D1FAE5]"
                    }`}
                  >
                    {n}
                  </span>
                )}
              </button>
              <button
                onClick={() => downloadZip(f.items, [f.name], f.id)}
                disabled={!!zipBusy || n === 0}
                title={`Download ${f.name}'s schemes as HTML`}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-lg transition-all disabled:opacity-30 disabled:cursor-not-allowed text-[#059669] hover:text-[#064E3B] hover:bg-[#F0FDF4]"
              >
                {zipBusy === f.id ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
              </button>
            </div>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border-2 border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-700">
          {error}
        </div>
      )}

      <div className="flex items-center gap-2 bg-white rounded-xl px-3 py-2 border-2 border-[#D1FAE5] max-w-md">
        <Search size={14} className="text-gray-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search teacher, subject or year…"
          className="flex-1 bg-transparent outline-none text-sm font-semibold text-[#064E3B]"
        />
      </div>

      {/* One row per scheme, read left to right like submitted lesson plans:
          which term, what it is, when it landed, and where checking has got to. */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-[#F0EFE2] p-6 flex items-center gap-2 text-sm font-bold text-[#064E3B]/50">
          <Loader2 size={16} className="animate-spin" /> Loading schemes…
        </div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-2xl border border-[#F0EFE2] p-10 text-center text-sm font-bold text-[#064E3B]/50">
          {rows.length === 0
            ? "No scheme has been submitted yet. Teachers submit from Educator Studio → Scheme of Work."
            : openFolder
              ? `Nothing from ${openFolder.name} under these filters.`
              : "Nothing under these filters."}
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-[#F0EFE2] overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left border-collapse">
              <thead>
                <tr className="bg-[#F0FDF4] border-b-2 border-[#D1FAE5] text-[9px] font-black uppercase tracking-widest text-[#064E3B]/50">
                  <th className="px-3 py-2.5 w-24">Term</th>
                  <th className="px-3 py-2.5">Title / Topic</th>
                  <th className="px-3 py-2.5 w-44">Submitted</th>
                  <th className="px-3 py-2.5 w-72">Approval</th>
                  <th className="px-3 py-2.5 w-40 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const s: Scheme = r.content.scheme;
                  const st: keyof typeof STAGE = r.status === "approved" || r.status === "changes_requested" ? r.status : "submitted";
                  const stage = STAGE[st];
                  const done = st === "approved";
                  const folder = folderOf(r);
                  const heading = [s.subject || "Untitled", s.yearGroup].filter(Boolean).join(" · ");
                  // The term's first few topics.
                  const topics = [...new Set((s.rows || []).map((w) => String(w.topic || "").trim()).filter(Boolean))];
                  const topicLine =
                    (topics.length ? topics.slice(0, 3).join(", ") + (topics.length > 3 ? ` +${topics.length - 3} more` : "") : "");
                  const returned = st === "changes_requested";
                  const note = String(r.review?.comment || "").trim();
                  const hasReturnNote = returned && (note || r.review?.by);
                  const saving = busy.endsWith(`:${r.id}`);
                  return (
                    <Fragment key={r.id}>
                      <tr className={`hover:bg-[#FFFEF8] transition-colors align-middle ${hasReturnNote ? "" : "border-b border-[#F0EFE2]"}`}>
                        {/* Term */}
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-2">
                            <FileText size={15} className="text-[#059669] shrink-0" />
                            <span className="text-xs font-black text-[#064E3B] whitespace-nowrap">
                              Term {r.term ?? s.term ?? "?"}
                            </span>
                          </div>
                        </td>

                        {/* Subject and year group, the topics under it, then who sent it */}
                        <td className="px-3 py-2.5">
                          <h4 className="font-black text-[#064E3B] text-sm leading-snug" title={schemeTitle(s)}>
                            {heading}
                          </h4>
                          {topicLine && (
                            <p className="text-[11px] font-bold text-[#064E3B]/70 leading-snug">{topicLine}</p>
                          )}
                          <div className="flex items-center gap-x-3 gap-y-0.5 mt-0.5 flex-wrap text-[9px] font-black uppercase tracking-wider text-[#064E3B]/45">
                            <span className="px-1.5 py-px rounded-md bg-[#F0FDF4] border border-[#D1FAE5] text-[#047857]">
                              {stageLabel(schemeStage(s))} · {schemeTemplate(s) === "language" ? "Language" : "Normal"}
                            </span>
                            <span className="flex items-center gap-1">
                              <User size={10} />
                              {r.teacherName || "Unknown Teacher"}
                            </span>
                            {folder && (
                              <span className="flex items-center gap-1 text-amber-600">
                                <FolderIcon size={9} /> {folder.name}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* When it landed, and when it was signed off or sent back */}
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col gap-0.5 text-[9px] font-black uppercase tracking-wider">
                            <span className="flex items-center gap-1 text-[#064E3B]/60">
                              <Calendar size={10} />
                              {stamp(r.submittedAt || r.timestamp) || "—"}
                            </span>
                            {done && r.review?.at && (
                              <span className="flex items-center gap-1 text-emerald-700">
                                <CheckCircle size={10} />
                                Approved {stamp(r.review.at)}
                              </span>
                            )}
                            {returned && r.review?.at && (
                              <span className="flex items-center gap-1 text-red-500">
                                <MessageSquare size={10} />
                                Returned {stamp(r.review.at)}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Where it has got to, and the decision */}
                        <td className="px-3 py-2.5">
                          <div className="flex flex-col items-start gap-1.5">
                            <span className={`flex items-center gap-1 px-1.5 py-px rounded-full text-[8px] font-black uppercase tracking-wider border ${stage.chip}`}>
                              <CheckCircle size={8} />
                              {stage.label}
                            </span>
                            {done && r.review?.by && (
                              <span className="text-[9px] font-bold text-emerald-700">Approved by {r.review.by}</span>
                            )}
                            <div className="flex items-center gap-1.5">
                              {done ? (
                                <>
                                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest bg-emerald-50 text-emerald-700 border-2 border-emerald-200">
                                    <CheckCircle size={11} /> Approved ✓
                                  </span>
                                  <button
                                    onClick={() => undo(r)}
                                    disabled={saving}
                                    title="Undo the approval — back to To Check"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white text-[#7C7A65] border-2 border-[#E7E5D8] text-[9px] font-black uppercase tracking-widest hover:bg-[#F9F8F0] hover:text-[#064E3B] hover:border-[#D1FAE5] transition-all active:scale-95 disabled:opacity-50"
                                  >
                                    {saving ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />} Undo
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    onClick={() => setStatus(r, "approved")}
                                    disabled={saving}
                                    title="Approve this scheme"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all bg-[#059669] text-white hover:bg-[#047857] active:scale-95 disabled:opacity-50"
                                  >
                                    {busy === `approved:${r.id}` ? <Loader2 size={11} className="animate-spin" /> : <CheckCircle size={11} />}
                                    Approve
                                  </button>
                                  <button
                                    onClick={() => openReturn(r)}
                                    disabled={saving}
                                    title="Send it back to the teacher with what to change"
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-400 text-amber-950 text-[9px] font-black uppercase tracking-widest hover:bg-amber-300 transition-all active:scale-95 disabled:opacity-50"
                                  >
                                    <MessageSquare size={11} /> Changes
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </td>

                        {/* Download, open, take off the list */}
                        <td className="px-3 py-2.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              onClick={() => downloadOne(r)}
                              className="p-2 bg-[#F0FDF4] text-[#064E3B] rounded-lg hover:bg-[#D1FAE5] transition-all active:scale-95 border border-[#D1FAE5]"
                              title="Download as HTML"
                            >
                              <Download size={14} />
                            </button>
                            <button
                              onClick={() => setViewId(r.id)}
                              className="flex items-center gap-1.5 px-2.5 py-2 bg-[#064E3B] text-white rounded-lg text-[9px] font-black uppercase tracking-widest hover:bg-[#059669] transition-all active:scale-95"
                            >
                              <Eye size={11} /> View
                            </button>
                            <button
                              onClick={() => takeOff(r)}
                              disabled={saving}
                              className="p-2 bg-red-50 text-red-600 rounded-lg hover:bg-red-100 transition-all active:scale-95 border border-red-100 disabled:opacity-50"
                              title="Take off this list — the teacher keeps it as a draft"
                            >
                              {busy === `draft:${r.id}` ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {/* Only when there is something to read — the reason it came back. */}
                      {hasReturnNote && (
                        <tr className="border-b border-[#F0EFE2]">
                          <td />
                          <td colSpan={4} className="px-3 pb-2.5">
                            <div className="rounded-lg bg-red-50 border border-red-100 px-3 py-2">
                              <p className="text-[9px] font-black uppercase tracking-widest text-red-500">
                                Returned to teacher{r.review?.by ? ` by ${r.review.by}` : ""}
                              </p>
                              {note && (
                                <p className="text-[11px] font-bold text-red-700 mt-0.5 whitespace-pre-wrap">{note}</p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* View: the scheme exactly as the printed form, with the decision to hand. */}
      {viewing && viewScheme && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-3 sm:p-6"
          onClick={() => setViewId(null)}
        >
          <div
            className="bg-white rounded-[1.75rem] w-full max-w-6xl h-full max-h-[94vh] shadow-2xl flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center gap-3 px-5 py-4 border-b-2 border-[#F0FDF4]">
              <div className="min-w-0 flex-1">
                <div className="text-lg font-black text-[#064E3B] truncate">{schemeTitle(viewScheme)}</div>
                <div className="text-xs font-bold text-[#064E3B]/60">
                  {nameOf(viewing)} · submitted {stamp(viewing.submittedAt || viewing.timestamp)}
                  {viewing.review?.at && viewing.status !== "submitted"
                    ? ` · ${SCHEME_STATUS_LABEL[viewing.status as SchemeStatus].toLowerCase()} by ${viewing.review.by || "admin"} on ${stamp(viewing.review.at)}`
                    : ""}
                </div>
              </div>
              <button
                onClick={() => downloadOne(viewing)}
                className="p-2 bg-[#F0FDF4] text-[#064E3B] rounded-lg hover:bg-[#D1FAE5] transition-all border border-[#D1FAE5]"
                title="Download as HTML"
              >
                <Download size={16} />
              </button>
              {viewing.status !== "approved" && (
                <>
                  <button
                    onClick={async () => {
                      if (await setStatus(viewing, "approved")) setViewId(null);
                    }}
                    disabled={!!busy}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest bg-[#059669] text-white hover:bg-[#047857] disabled:opacity-50"
                  >
                    {busy === `approved:${viewing.id}` ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} />}
                    Approve
                  </button>
                  <button
                    onClick={() => openReturn(viewing)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-400 text-amber-950 text-[10px] font-black uppercase tracking-widest hover:bg-amber-300"
                  >
                    <MessageSquare size={12} /> Changes
                  </button>
                </>
              )}
              <button onClick={() => setViewId(null)} className="p-2 hover:bg-gray-100 rounded-full" title="Close">
                <X size={18} />
              </button>
            </div>
            <iframe
              title="Scheme of Work"
              srcDoc={html}
              className="flex-1 w-full bg-white"
              onLoad={(e) => {
                /* A lesson plan named in the Lesson Plan column opens here in
                   the app — the teacher's current plan, read-only, the way a
                   submitted lesson plan opens — rather than in a new tab. */
                const doc = (e.currentTarget as HTMLIFrameElement).contentDocument;
                if (!doc || !onOpenPlan) return;
                doc.addEventListener("click", (ev) => {
                  const a = (ev.target as HTMLElement | null)?.closest?.("a");
                  const id = a ? lessonPlanIdIn(a.getAttribute("href") || "") : null;
                  if (!id) return;
                  ev.preventDefault();
                  reopenSchemeId = viewing.id;
                  onOpenPlan(id);
                });
              }}
            />
          </div>
        </div>
      )}

      {/* Send back with what to change */}
      {returning && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] p-8 max-w-xl w-full shadow-2xl space-y-5">
            <div className="flex justify-between items-start gap-4">
              <div>
                <h4 className="text-xl font-black text-[#064E3B]">Request Changes</h4>
                <p className="text-xs font-bold text-[#064E3B]/50 mt-1">
                  {schemeTitle(returning.content.scheme)} • {nameOf(returning)}
                </p>
              </div>
              <button onClick={() => setReturnId(null)} className="p-2 hover:bg-gray-100 rounded-full shrink-0">
                <X size={18} />
              </button>
            </div>
            <div className="space-y-1">
              <label className="text-[10px] font-black uppercase tracking-widest text-[#064E3B]/40">
                What needs fixing
              </label>
              <textarea
                autoFocus
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="e.g. Weeks 6 and 7 need an outline, and the resources column is empty."
                className="w-full h-28 p-3 bg-[#F0FDF4] border-2 border-[#D1FAE5] rounded-xl text-sm font-medium resize-none outline-none focus:border-[#059669]"
              />
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setReturnId(null)}
                className="flex-1 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-white text-[#064E3B] border-2 border-[#D1FAE5] hover:border-[#059669] transition-all"
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const id = returning.id;
                  await sendBack();
                  if (viewId === id) setViewId(null);
                }}
                disabled={!!busy}
                className="flex-1 py-3 rounded-xl font-black text-xs uppercase tracking-widest bg-amber-400 text-amber-950 hover:bg-amber-300 transition-all shadow-md disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                {busy.startsWith("changes_requested:") ? <Loader2 size={16} className="animate-spin" /> : <MessageSquare size={16} />}
                Send Back To Teacher
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
