"use client";
import { useRef, useState } from "react";
import { api, localDate } from "@/lib/client";
import { posterAndDuration, shareFile, uploadVideo } from "@/lib/clip-client";
import { CLIP_KINDS, CLIP_KIND_LABEL, KEEP_DAYS, clipTitle, kindForExercise, metricForExercise, metricsForKind, type Clip, type ClipKind } from "@/lib/clips";
import { METRIC_BY_KEY, fmtNum, type MetricKey } from "@/lib/numbers";
import { Sheet } from "./ScheduleEditor";
import { IconCamera } from "./icons";
import { NumberInput } from "./ui";

export type ClipLink = { exerciseId?: string | null; workoutId?: string | null; sessionId?: string | null; kind?: ClipKind; date?: string; note?: string };

/**
 * Record (opens the phone's camera — slow-mo works) or pick from Photos, then upload and tag.
 * After it's saved, one tap opens the share sheet to drop it in the family's shared album.
 */
export default function RecordButton({ athleteId, link, values = [], details = [], label = "Record", className = "", onAdded }: {
  athleteId?: string; link: ClipLink; values?: number[]; details?: string[]; label?: string; className?: string; onAdded?: (c: Clip) => void;
}) {
  const cam = useRef<HTMLInputElement>(null);
  const lib = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  return (
    <>
      <span className={`rec-btns ${className}`}>
        <button type="button" className="rec-btn" onClick={() => cam.current?.click()}><IconCamera size={16} />{label}</button>
        <button type="button" className="rec-btn ghost" onClick={() => lib.current?.click()} aria-label="Add a video from Photos">From Photos</button>
      </span>
      <input ref={cam} type="file" accept="video/*" capture="environment" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      <input ref={lib} type="file" accept="video/*" hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
      {file && <UploadSheet file={file} athleteId={athleteId} link={link} values={values} details={details} onClose={() => setFile(null)} onAdded={onAdded} />}
    </>
  );
}

function UploadSheet({ file, athleteId, link, values, details, onClose, onAdded }: {
  file: File; athleteId?: string; link: ClipLink; values: number[]; details: string[]; onClose: () => void; onAdded?: (c: Clip) => void;
}) {
  const kind0 = link.kind ?? kindForExercise(link.exerciseId);
  const [pct, setPct] = useState(0);
  const [clip, setClip] = useState<Clip | null>(null);
  const [err, setErr] = useState("");
  const [kind, setKind] = useState<ClipKind>(kind0);
  const [metric, setMetric] = useState<MetricKey | null>(metricForExercise(link.exerciseId, kind0));
  const [value, setValue] = useState<number | null>(null);
  const [note, setNote] = useState(link.note ?? "");
  const [detail, setDetail] = useState(details.length ? details[details.length - 1] : "");
  const [shared, setShared] = useState(false);
  const started = useRef(false);
  const q = athleteId ? `?user=${athleteId}` : "";

  if (!started.current) {
    started.current = true;
    (async () => {
      try {
        const [pathname, meta] = await Promise.all([uploadVideo(file, setPct), posterAndDuration(file)]);
        const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: {
          action: "add", pathname, contentType: file.type, size: file.size, ...meta, kind: kind0, metric,
          note: link.note ?? "", exerciseId: link.exerciseId ?? null, workoutId: link.workoutId ?? null, sessionId: link.sessionId ?? null, date: link.date ?? localDate(),
        } });
        setClip(r.clip); onAdded?.(r.clip);
      } catch (e) { setErr((e as Error).message); }
    })();
  }

  async function saveTags() {
    if (!clip) return;
    try {
      const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: { action: "update", id: clip.id, kind, metric, value, note, detail } });
      onAdded?.(r.clip);
    } catch {}
    onClose();
  }
  async function toAlbum() {
    setErr("");
    try { if (await shareFile(file, "Practice clip")) setShared(true); } catch (e) { setErr((e as Error).message); }
  }
  const m = metric ? METRIC_BY_KEY.get(metric) : null;
  const options = metricsForKind(kind);

  return (
    <Sheet title={clip ? "Clip saved" : "Saving clip…"} onClose={() => { if (clip || err || confirm("Stop saving this clip?")) (clip ? saveTags() : onClose()); }}>
      <p className="small muted" style={{ marginTop: 0 }}>{clipTitle({ exerciseId: link.exerciseId ?? null, kind })} · {(file.size / 1048576).toFixed(0)} MB</p>
      {!clip && !err && <div className="upload-bar"><div style={{ width: `${Math.max(4, pct)}%` }} /></div>}
      {err && <p className="error">{err}</p>}

      <button className={`wide ${shared ? "" : "primary"}`} style={{ marginTop: 10 }} onClick={toAlbum}>{shared ? "✓ Shared — add again" : "Save to our shared album"}</button>
      <p className="small muted" style={{ margin: "6px 0 12px" }}>Opens the share sheet: tap <b>Shared Album</b> and pick ours (or <b>Save Video</b>, then add it from Photos). The album keeps every clip; the app keeps this one {KEEP_DAYS} days unless you star it.</p>

      {!link.exerciseId && (<>
        <div className="field-label">What is it?</div>
        <div className="chips" style={{ marginBottom: 10 }}>
          {CLIP_KINDS.map((k) => <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => { setKind(k); setMetric(metricForExercise(null, k)); }}>{CLIP_KIND_LABEL[k]}</button>)}
        </div>
      </>)}
      {options.length > 0 && (<>
        <div className="field-label">Measured</div>
        <div className="chips" style={{ marginBottom: 8 }}>
          {options.map((k) => <button key={k} className={`chip ${metric === k ? "on" : ""}`} onClick={() => setMetric(metric === k ? null : k)}>{METRIC_BY_KEY.get(k)!.short}</button>)}
        </div>
        {m && <>
          {values.length > 0 && <div className="chips" style={{ marginBottom: 8 }}>
            {[...new Set(values)].slice(-8).map((v) => <button key={v} className={`chip ${value === v ? "on" : ""}`} onClick={() => setValue(v)}>{fmtNum(v, m.decimals)}</button>)}
          </div>}
          <NumberInput aria-label="Reading" value={value} decimals={m.decimals} placeholder={`This rep (${m.unit}) — optional`} onChange={setValue} />
        </>}
      </>)}
      {kind === "workout" && (<>
        <div className="field-label">The set</div>
        {details.length > 0 && <div className="chips" style={{ marginBottom: 8 }}>
          {[...new Set(details)].slice(-6).map((d) => <button key={d} className={`chip ${detail === d ? "on" : ""}`} onClick={() => setDetail(d)}>{d}</button>)}
        </div>}
        <input className="note-input" placeholder="e.g. 135 lb × 5 (optional)" value={detail} onChange={(e) => setDetail(e.target.value)} />
      </>)}
      <input className="note-input" style={{ marginTop: 8 }} placeholder="Note (what to look at)" value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="wide" style={{ marginTop: 10 }} disabled={!clip} onClick={saveTags}>{clip ? "Done" : `Uploading ${Math.round(pct)}%…`}</button>
    </Sheet>
  );
}
