"use client";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "@/lib/client";
import { BLOCK_KINDS, BLOCK_LABEL, DAY_SHORT, DOW, fmtRange, type Block, type BlockKind, type ScheduleRecord } from "@/lib/schedule";
import { toDataUrl } from "./ScreenshotImport";
import { IconClose } from "./icons";

const DEFAULTS: Record<BlockKind, [string, string]> = {
  school: ["07:30", "14:45"], work: ["16:00", "20:00"], trainer: ["16:00", "17:00"], team: ["17:00", "19:00"], lesson: ["18:00", "19:00"], busy: ["17:00", "18:00"],
};
const ORDER = [1, 2, 3, 4, 5, 6, 0];

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  // Rendered at the top of the page so a sheet opened from inside another sheet stacks on top of it.
  const el = (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="row between" style={{ marginBottom: 10 }}><h2 style={{ margin: 0 }}>{title}</h2><button className="link" aria-label="Close" onClick={onClose}><IconClose /></button></div>
        {children}
      </div>
    </div>
  );
  return typeof document === "undefined" ? el : createPortal(el, document.body);
}
export { Sheet };

/** Edit one day's blocks (school, work, trainer…). */
export function BlockList({ blocks, onChange, kinds = BLOCK_KINDS }: { blocks: Block[]; onChange: (b: Block[]) => void; kinds?: BlockKind[] }) {
  const set = (i: number, p: Partial<Block>) => onChange(blocks.map((b, j) => (j === i ? { ...b, ...p } : b)));
  return (
    <div className="block-list">
      {blocks.map((b, i) => (
        <div key={i} className={`block-row k-${b.kind}`}>
          <select aria-label="What" value={b.kind} onChange={(e) => set(i, { kind: e.target.value as BlockKind })}>
            {kinds.map((k) => <option key={k} value={k}>{BLOCK_LABEL[k]}</option>)}
          </select>
          <input type="time" aria-label="Starts" value={b.start} onChange={(e) => set(i, { start: e.target.value })} />
          <span className="muted">–</span>
          <input type="time" aria-label="Ends" value={b.end} onChange={(e) => set(i, { end: e.target.value })} />
          <button className="link" aria-label="Remove" onClick={() => onChange(blocks.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div className="chips" style={{ marginTop: 6 }}>
        {kinds.map((k) => (
          <button key={k} className="chip" onClick={() => onChange([...blocks, { kind: k, start: DEFAULTS[k][0], end: DEFAULTS[k][1] }])}>+ {BLOCK_LABEL[k]}</button>
        ))}
      </div>
    </div>
  );
}

export const blockText = (b: Block) => `${b.label || BLOCK_LABEL[b.kind]} ${fmtRange(b)}`;

/** The usual week (repeats every week; single days can be changed separately). */
export function UsualWeekEditor({ user, name, parent, onClose, onSaved }: { user: string; name: string; parent?: boolean; onClose: () => void; onSaved: () => void }) {
  const [usual, setUsual] = useState<Block[][] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { api<{ schedule: ScheduleRecord }>(`/api/schedule?user=${user}`).then((r) => setUsual(r.schedule.usual), (e) => setErr(e.message)); }, [user]);
  const kinds: BlockKind[] = parent ? ["work", "busy"] : BLOCK_KINDS;
  async function save() {
    setBusy(true); setErr("");
    try { await api("/api/schedule", { method: "PUT", body: { user, usual } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={parent ? "Your usual week" : `${name}'s usual week`} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>{parent ? "When you're working or busy. Practice suggestions avoid these times." : "School, work, gym with her trainer, team practice. Change single days later from the week view."}</p>
      {!usual && !err && <p className="muted"><span className="spinner" />Loading…</p>}
      {usual && ORDER.map((d) => (
        <div key={d} className="usual-day">
          <div className="row between"><b>{DAY_SHORT[d]}</b>
            {d === 1 && usual[1].length > 0 && <button className="link small" onClick={() => setUsual(usual.map((x, i) => (i >= 2 && i <= 5 ? usual[1].map((b) => ({ ...b })) : x)))}>Copy to Tue–Fri</button>}
          </div>
          <BlockList blocks={usual[d]} kinds={kinds} onChange={(b) => setUsual(usual.map((x, i) => (i === d ? b : x)))} />
        </div>
      ))}
      {err && <p className="error">{err}</p>}
      <button className="primary wide" disabled={!usual || busy} onClick={save}>{busy ? "Saving…" : "Save usual week"}</button>
    </Sheet>
  );
}

/** Change one date only ("this week only"). */
export function DayEditor({ user, name, date, blocks, changed, parent, onClose, onSaved }: {
  user: string; name: string; date: string; blocks: Block[]; changed: boolean; parent?: boolean; onClose: () => void; onSaved: () => void;
}) {
  const [b, setB] = useState<Block[]>(blocks.map((x) => ({ ...x })));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function put(v: Block[] | null) {
    setBusy(true); setErr("");
    try { await api("/api/schedule", { method: "PUT", body: { user, date, blocks: v } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  return (
    <Sheet title={`${parent ? "You" : name} · ${label}`} onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>Just this day. The usual week stays the same.</p>
      <BlockList blocks={b} kinds={parent ? ["work", "busy"] : BLOCK_KINDS} onChange={setB} />
      {err && <p className="error">{err}</p>}
      <button className="primary wide" disabled={busy} onClick={() => put(b)} style={{ marginTop: 12 }}>{busy ? "Saving…" : "Save this day"}</button>
      {changed && <button className="link wide" disabled={busy} onClick={() => put(null)} style={{ marginTop: 8 }}>Back to the usual {DAY_SHORT[DOW(date)]}</button>}
    </Sheet>
  );
}

type Shift = { date: string; start: string; end: string; label: string };
/** Read a week of work shifts from screenshots; images are not kept. */
export function ShiftReader({ user, name, weekStart, onClose, onSaved }: { user: string; name: string; weekStart: string; onClose: () => void; onSaved: () => void }) {
  const [shifts, setShifts] = useState<Shift[] | null>(null);
  const [week, setWeek] = useState(weekStart);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function read(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setErr("");
    try {
      const images = await Promise.all([...files].slice(0, 3).map((f) => toDataUrl(f)));
      const r = await api<{ weekStart: string; shifts: Shift[] }>("/api/schedule", { body: { images, weekStart: week } });
      setShifts(r.shifts); setWeek(r.weekStart);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  async function apply() {
    setBusy(true); setErr("");
    try { await api("/api/schedule", { method: "PUT", body: { user, weekStart: week, shifts } }); onSaved(); onClose(); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  }
  const wk = new Date(`${week}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return (
    <Sheet title="Work shifts from a screenshot" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>Screenshot {name}&apos;s schedule (the app, a text, or a photo of the posted schedule). It fills in the week of {wk}. The picture isn&apos;t saved.</p>
      <label className="button wide" style={{ textAlign: "center" }}>
        {busy && !shifts ? <><span className="spinner" />Reading…</> : shifts ? "Pick a different screenshot" : "Choose screenshot(s)"}
        <input type="file" accept="image/*" multiple hidden onChange={(e) => read(e.target.files)} />
      </label>
      {shifts && (
        <div style={{ marginTop: 12 }}>
          {shifts.length === 0 && <p className="small muted">No shifts found for that week — applying clears work for the week.</p>}
          {shifts.map((s, i) => (
            <div key={i} className="block-row k-work">
              <span style={{ flex: 1 }}>{new Date(`${s.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span>
              <input type="time" aria-label="Starts" value={s.start} onChange={(e) => setShifts(shifts.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)))} />
              <span className="muted">–</span>
              <input type="time" aria-label="Ends" value={s.end} onChange={(e) => setShifts(shifts.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)))} />
              <button className="link" aria-label="Remove" onClick={() => setShifts(shifts.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <button className="primary wide" style={{ marginTop: 12 }} disabled={busy} onClick={apply}>{busy ? "Saving…" : `Use these for the week of ${wk}`}</button>
        </div>
      )}
      {err && <p className="error">{err}</p>}
    </Sheet>
  );
}
