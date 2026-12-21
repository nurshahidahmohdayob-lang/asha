/* ═════════════════ Scheme of Work — the teacher guide, in the app ══════════
   The same interactive slide deck that is handed out as a file
   (src/guides/scheme-of-work-guide.html), opened over the page from the
   Guide button on the Scheme of Work and the admin's Schemes of Work page.

   The deck is loaded only when the guide is opened, and shown through
   srcDoc rather than as a page of its own: the app's service worker keeps
   the last page loaded as the offline home page, and a guide opened as a
   page would have taken that place. The crest is the one the scheme
   download already carries, put in when the guide opens. */

import { useEffect, useState } from "react";
import { Download, Loader2, X } from "lucide-react";
import { SCHOOL_LOGO_DATA_URI } from "../constants/schoolLogo";

const TITLE = "ZERA Scheme of Work – Teacher Guide";

export default function SchemeGuide({ onClose }: { onClose: () => void }) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    import("../guides/scheme-of-work-guide.html?raw")
      .then((m) => {
        if (alive) setHtml(String(m.default).split("%%LOGO%%").join(SCHOOL_LOGO_DATA_URI));
      })
      .catch((err) => {
        console.error("Could not load the Scheme of Work guide:", err);
        if (alive) setError("The guide could not be loaded. Check your connection and try again.");
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  /** The guide as one file, to send to the rest of the staff. */
  const download = () => {
    if (!html) return;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${TITLE}.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  return (
    <div className="fixed inset-0 z-[150] flex flex-col bg-[#0b2a1b]">
      <div className="flex shrink-0 items-center gap-3 border-b border-white/10 px-4 py-2.5 text-white">
        <span className="rounded bg-white/15 px-2 py-0.5 text-[11px] font-black uppercase tracking-wider text-[#FACC15]">
          Guide
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-bold">How the Scheme of Work works</p>
        <button
          onClick={download}
          disabled={!html}
          title="Save the guide as one file — send it to the rest of the staff"
          className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-bold hover:bg-white/20 disabled:opacity-50"
        >
          <Download className="h-4 w-4" />
          Download
        </button>
        <button
          onClick={onClose}
          className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-sm font-bold hover:bg-white/20"
        >
          <X className="h-4 w-4" />
          Close
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        {html ? (
          <iframe
            title={TITLE}
            srcDoc={html}
            className="absolute inset-0 h-full w-full border-0"
            // Arrow keys move the slides straight away, without a click first.
            onLoad={(e) => (e.currentTarget as HTMLIFrameElement).contentWindow?.focus()}
          />
        ) : (
          <div className="flex h-full items-center justify-center gap-2 text-sm font-bold text-white/70">
            {error || (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Opening the guide…
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
