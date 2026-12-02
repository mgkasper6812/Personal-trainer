"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { parseReadings, RADAR_LABEL, radarSummary, type RadarKind } from "@/lib/radar";
import { toDataUrl } from "./ScreenshotImport";
import { Sheet } from "./ScheduleEditor";
import { Segmented } from "./ui";

/** Bring in Pocket Radar readings: a screenshot of the app, its CSV export, or typed speeds. Screenshots aren't kept. */
export default function RadarImport({ kind: initial = "ev", fixedKind, title = "Pocket Radar readings", action = "Use these", onDone, onClose }: {
  kind?: RadarKind; fixedKind?: boolean; title?: string; action?: string; onDone: (readings: number[], kind: RadarKind) => void | Promise<void>; onClose: () => void;
}) {
  const [kind, setKind] = useState<RadarKind>(initial);
  const [mode, setMode] = useState<"photo" | "type" | "csv">("photo");
  const [text, setText] = useState("");
  const [readings, setReadings] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const sum = radarSummary(readings);

  async function shots(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setErr("");
    try {
      const images = await Promise.all([...files].slice(0, 4).map((f) => toDataUrl(f)));
      const r = await api<{ readings: number[] }>("/api/radar", { body: { action: "read", images } });
      setReadings((x) => [...x, ...r.readings]);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function csv(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    const r = parseReadings(await f.text());
    if (!r.length) setErr("No speeds found in that file."); else { setErr(""); setReadings((x) => [...x, ...r]); }
  }
  async function done() {
    setBusy(true);
    try { await onDone(readings, kind); onClose(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  }

  return (
    <Sheet title={title} onClose={onClose}>
      {!fixedKind && <><Segmented options={["ev", "throw"] as const} value={kind} onChange={setKind} labels={RADAR_LABEL} /><div style={{ height: 10 }} /></>}
      <Segmented options={["photo", "type", "csv"] as const} value={mode} onChange={setMode} labels={{ photo: "Screenshot", type: "Type speeds", csv: "CSV export" }} />
      <div style={{ height: 10 }} />
      {mode === "photo" && <label className="file-btn wide">{busy ? <><span className="spinner" />Reading…</> : "Choose screenshot(s) from the Pocket Radar app"}
        <input type="file" accept="image/*" multiple hidden onChange={(e) => shots(e.target.files)} /></label>}
      {mode === "type" && <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <input inputMode="decimal" placeholder="e.g. 58 61.5 63 60" value={text} onChange={(e) => setText(e.target.value)} />
        <button onClick={() => { const r = parseReadings(text); setReadings((x) => [...x, ...r]); setText(""); }} disabled={!text.trim()}>Add</button>
      </div>}
      {mode === "csv" && <label className="file-btn wide">Choose the exported file (.csv)<input type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => csv(e.target.files)} /></label>}
      {readings.length > 0 && (<>
        <div className="radar-readings">
          {readings.map((r, i) => <button key={i} className="chip" aria-label={`Remove ${r}`} onClick={() => setReadings(readings.filter((_, j) => j !== i))}>{r} ×</button>)}
        </div>
        {sum && <p className="small"><b>Best {sum.best} mph</b> · avg {sum.avg} · {sum.n} reading{sum.n === 1 ? "" : "s"}</p>}
      </>)}
      {err && <p className="error">{err}</p>}
      <p className="small muted">The best reading counts toward her {RADAR_LABEL[kind].toLowerCase()}; every reading is kept in the notes.</p>
      <button className="primary wide" disabled={!readings.length || busy} onClick={done}>{busy && readings.length ? "Saving…" : action}</button>
    </Sheet>
  );
}
