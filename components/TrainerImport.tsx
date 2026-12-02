"use client";
import { useState } from "react";
import { api, localDate } from "@/lib/client";
import { getExercise } from "@/lib/exercises";
import type { TrainerSheet } from "@/lib/schemas";
import { toDataUrl } from "./ScreenshotImport";
import { Sheet } from "./ScheduleEditor";
import { Segmented } from "./ui";

type Preview = { preview: TrainerSheet; sheetUrl: string | null; clearOthers: boolean };

const rx = (e: TrainerSheet["workouts"][number]["exercises"][number]) => {
  const reps = e.repsMin ? (e.repsMax && e.repsMax !== e.repsMin ? `${e.repsMin}–${e.repsMax}` : `${e.repsMin}`) : "";
  const main = e.seconds ? `${e.sets} × ${e.seconds}s` : e.minutes ? `${e.minutes} min` : reps ? `${e.sets} × ${reps}` : `${e.sets} sets`;
  return [main, e.weightLb ? `${e.weightLb} lb` : "", e.notes].filter(Boolean).join(" · ");
};

/** Bring in the trainer's at-home plan from his Google Sheet (or pasted cells / screenshots), check it, then save. */
export default function TrainerImport({ athleteId, name, initialUrl, sync, onClose, onSaved }: {
  athleteId: string; name: string; initialUrl?: string | null; sync?: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [mode, setMode] = useState<"link" | "paste" | "photo">("link");
  const [url, setUrl] = useState(initialUrl ?? "");
  const [text, setText] = useState("");
  const [p, setP] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const q = `?athlete=${athleteId}`;

  async function preview(images?: string[]) {
    setBusy(true); setErr("");
    try {
      const body = sync ? { action: "sync" } : { action: "preview", ...(mode === "link" ? { url } : mode === "paste" ? { text } : { images }) };
      setP(await api<Preview>(`/api/trainer${q}`, { body }));
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function save() {
    if (!p) return;
    setBusy(true); setErr("");
    try { await api(`/api/trainer${q}`, { body: { action: "save", preview: p.preview, sheetUrl: p.sheetUrl, clearOthers: p.clearOthers, date: localDate() } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  if (p) {
    const fresh = p.preview.workouts.flatMap((w) => w.exercises.filter((e) => !e.libraryId)).length;
    return (
      <Sheet title="Check his plan" onClose={onClose}>
        <p className="small muted" style={{ marginTop: 0 }}><b>{p.preview.title}</b>{p.preview.notes ? ` — ${p.preview.notes}` : ""}</p>
        {p.preview.workouts.map((w, i) => (
          <div key={i} className="card trainer-preview">
            <div className="row between"><b>{w.name}</b><span className="pill">{w.day || "No day set"}</span></div>
            <ul className="plain-list">
              {w.exercises.map((e, j) => (
                <li key={j}>
                  {e.superset && <b className="accent-text">{e.superset} </b>}{e.name}
                  {e.libraryId ? <span className="small muted"> → {getExercise(e.libraryId)?.name}</span> : <span className="tag-new">new</span>}
                  <div className="small muted">{rx(e)}</div>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {fresh > 0 && <p className="small muted">{fresh} exercise{fresh === 1 ? " isn't" : "s aren't"} in the app yet — {fresh === 1 ? "it'll" : "they'll"} be added with his name and notes.</p>}
        {p.preview.workouts.some((w) => !w.day) && <p className="small warn">Some workouts have no day. They&apos;ll be saved as routines {name} can start any time; set their days on the Train tab.</p>}
        <label className="check-row">
          <input type="checkbox" checked={p.clearOthers} onChange={(e) => setP({ ...p, clearOthers: e.target.checked })} />
          <span>He leads strength — clear the coach&apos;s other workout days<span className="small muted" style={{ display: "block" }}>The coach&apos;s routines stay in the library.</span></span>
        </label>
        {err && <p className="error">{err}</p>}
        <button className="primary wide" disabled={busy} onClick={save}>{busy ? "Saving…" : `Save to ${name}'s plan`}</button>
        <button className="link wide" style={{ marginTop: 8 }} onClick={() => setP(null)}>Back</button>
      </Sheet>
    );
  }

  return (
    <Sheet title={sync ? "Pull the latest from his sheet" : "Trainer's home plan"} onClose={onClose}>
      {sync ? (
        <p className="small muted" style={{ marginTop: 0 }}>Reads his sheet again so you can check the changes before saving.</p>
      ) : (<>
        <Segmented options={["link", "paste", "photo"] as const} value={mode} onChange={setMode} labels={{ link: "Sheet link", paste: "Paste cells", photo: "Screenshot" }} />
        <div style={{ height: 12 }} />
        {mode === "link" && <>
          <input placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setUrl(e.target.value)} inputMode="url" />
          <p className="small muted">In Google Sheets: <b>Share → General access → Anyone with the link (Viewer)</b>, then copy the link while on the tab with the workouts. When he updates the sheet, tap <b>Pull latest</b>.</p>
        </>}
        {mode === "paste" && <>
          <textarea rows={8} placeholder="Select the cells in his sheet, copy, and paste here" value={text} onChange={(e) => setText(e.target.value)} />
          <p className="small muted">Use this if the sheet can&apos;t be shared.</p>
        </>}
        {mode === "photo" && <label className="file-btn wide">{busy ? <><span className="spinner" />Reading…</> : "Choose screenshot(s)"}
          <input type="file" accept="image/*" multiple hidden onChange={async (e) => { const f = e.target.files; if (f?.length) preview(await Promise.all([...f].slice(0, 4).map((x) => toDataUrl(x)))); }} />
        </label>}
      </>)}
      {err && <p className="error">{err}</p>}
      {mode !== "photo" && <button className="primary wide" style={{ marginTop: 12 }} disabled={busy || (!sync && (mode === "link" ? !url.trim() : !text.trim()))} onClick={() => preview()}>
        {busy ? <><span className="spinner" />Reading his plan…</> : "Read it"}</button>}
    </Sheet>
  );
}
