"use client";
import { useCallback, useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import type { WaterView } from "@/lib/water";
import { Stepper } from "./ui";

/** Ounces you'd want by now to stay on pace: even sipping from 7am to 8pm. */
export function paceNow(goalOz: number) {
  const d = new Date();
  const m = d.getHours() * 60 + d.getMinutes();
  return Math.round(goalOz * Math.min(1, Math.max(0, (m - 7 * 60) / (13 * 60))));
}

export function waterStatus(w: WaterView | null): { text: string; state: "done" | "part" | "todo" } {
  if (!w) return { text: "…", state: "todo" };
  if (w.oz >= w.goalOz) return { text: `${w.oz} oz · goal hit`, state: "done" };
  return { text: `${w.oz} / ${w.goalOz} oz`, state: w.oz ? "part" : "todo" };
}

/** Today's water, kept in step across the chip, the row and the card. */
export function useWater(date: string, viewUser: string | null, on: boolean) {
  const [w, setW] = useState<WaterView | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback(async () => {
    try { setW(await api<WaterView>(`/api/water?date=${date}${viewUser ? `&user=${viewUser}` : ""}`)); } catch (e) { setErr((e as Error).message); }
  }, [date, viewUser]);
  useEffect(() => { if (on) load(); }, [on, load]);
  const post = useCallback(async (b: Record<string, unknown>, optimistic?: (x: WaterView) => WaterView) => {
    setErr("");
    if (optimistic) setW((x) => (x ? optimistic(x) : x));
    try {
      const x = await api<WaterView & { ok?: boolean }>("/api/water", { body: b });
      if (x.ok) await load(); else setW(x);
    } catch (e) { setErr((e as Error).message); load(); }
  }, [load]);
  const add = useCallback((oz: number) => post({ date, add: oz }, (x) => ({ ...x, oz: x.oz + oz, entries: [...x.entries, { oz, at: new Date().toISOString() }] })), [post, date]);
  return { w, err, add, post, reload: load };
}
export type WaterState = ReturnType<typeof useWater>;

export default function WaterCard({ water, self, hero = false }: { water: WaterState; self: boolean; hero?: boolean }) {
  const { w, err, add, post } = water;
  const [edit, setEdit] = useState(false);
  const [custom, setCustom] = useState(false);
  const [goal, setGoal] = useState<number | null>(null);
  const [cup, setCup] = useState<number | null>(null);
  if (!w) return <p className="muted small" style={{ margin: 0 }}>{err || <><span className="spinner" />Loading water…</>}</p>;

  const isToday = w.date === localDate();
  const left = Math.max(0, w.goalOz - w.oz);
  const pct = Math.min(100, (w.oz / w.goalOz) * 100);
  const pace = isToday ? paceNow(w.goalOz) : w.goalOz;
  const behind = pace - w.oz;
  const glasses = Math.ceil(left / w.cupOz);
  const sizes = [...new Set([8, w.cupOz, 24, 32])].sort((a, b) => a - b);
  const maxBar = Math.max(w.goalOz, ...w.history.map((h) => h.oz));

  return (
    <div className={hero ? "hero water" : "water"}>
      {hero && <div className="eyebrow hero-eyebrow">Water</div>}
      <div className="row between" style={{ alignItems: "baseline", flexWrap: "nowrap" }}>
        <div className="row" style={{ alignItems: "baseline", gap: 4 }}>
          <b className="display" style={{ fontSize: hero ? 40 : 30 }}>{w.oz}</b>
          <span className="small muted">/ {w.goalOz} oz</span>
        </div>
        <span className="small" style={{ color: left ? "var(--muted)" : "var(--accent2)", fontWeight: left ? 400 : 700 }}>
          {left ? `${left} oz to go · ${glasses} glass${glasses === 1 ? "" : "es"}` : "Goal hit ✓"}
        </span>
      </div>
      <div className="progress thick" style={{ margin: "8px 0 6px" }}><div style={{ width: `${pct}%`, background: "var(--accent2)" }} /></div>
      {isToday && left > 0 && (
        <p className="small muted" style={{ margin: "0 0 10px" }}>
          {behind > 4 ? <><b style={{ color: "var(--warn)" }}>{behind} oz behind pace.</b> Drink a glass now.</> : "On pace — keep sipping."}
        </p>
      )}

      {self && (<>
        <div className="water-add">
          {sizes.map((oz) => <button key={oz} className={oz === w.cupOz ? "primary" : ""} onClick={() => add(oz)}>+{oz} oz</button>)}
          <button onClick={() => setCustom(!custom)} aria-expanded={custom}>Other</button>
        </div>
        {custom && <CustomAdd onAdd={(oz) => { add(oz); setCustom(false); }} />}
        {w.entries.length > 0 && (
          <div className="row between small" style={{ marginTop: 8 }}>
            <span className="muted">{w.entries.length} logged · last {w.entries.at(-1)!.oz} oz at {new Date(w.entries.at(-1)!.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span>
            <button className="link" onClick={() => post({ date: w.date, undo: true }, (x) => ({ ...x, oz: x.oz - (x.entries.at(-1)?.oz ?? 0), entries: x.entries.slice(0, -1) }))}>Undo</button>
          </div>
        )}
      </>)}

      <div className="water-bars" aria-label="Last 14 days">
        <div className="wb-track">
          <b className="wb-goal" style={{ bottom: `${(w.goalOz / maxBar) * 100}%` }} />
          {w.history.map((h) => (
            <i key={h.date} className={`${h.oz >= w.goalOz ? "hit" : ""} ${h.date === w.date ? "sel" : ""}`} title={`${h.date}: ${h.oz} oz`}
              style={{ height: `${h.oz ? Math.max(4, (h.oz / maxBar) * 100) : 0}%` }} />
          ))}
        </div>
        <div className="wb-days">{w.history.map((h) => <span key={h.date} className={h.date === w.date ? "sel" : ""}>{"SMTWTFS"[new Date(`${h.date}T12:00:00`).getDay()]}</span>)}</div>
      </div>
      <div className="row between small" style={{ marginTop: 6 }}>
        <span className="muted">{w.streak ? <><b style={{ color: "var(--accent2)" }}>{w.streak}-day streak</b> at goal</> : "Hit your goal to start a streak"}</span>
        {self && <button className="link" onClick={() => { setEdit(!edit); setGoal(w.goalOz); setCup(w.cupOz); }}>{edit ? "Close" : "Goal & glass"}</button>}
      </div>

      {edit && self && (
        <div className="card" style={{ marginTop: 10 }}>
          <div className="field"><div className="field-label">Daily goal</div><Stepper value={goal} onChange={setGoal} step={8} min={16} max={300} unit="oz" /></div>
          <p className="small muted" style={{ marginTop: -6 }}>{w.autoGoal ? "Set automatically: about half your body weight in ounces." : "Your own goal."} More on workout days and hot days.</p>
          <div className="field"><div className="field-label">Your usual glass / bottle</div><Stepper value={cup} onChange={setCup} step={4} min={4} max={64} unit="oz" /></div>
          <div className="row" style={{ flexWrap: "nowrap" }}>
            <button className="primary" style={{ flexGrow: 1 }} onClick={() => { post({ goalOz: goal, cupOz: cup }); setEdit(false); }}>Save</button>
            {!w.autoGoal && <button onClick={() => { post({ goalOz: null }); setEdit(false); }}>Use automatic</button>}
          </div>
        </div>
      )}
      {err && <p className="error small">{err}</p>}
    </div>
  );
}

function CustomAdd({ onAdd }: { onAdd: (oz: number) => void }) {
  const [oz, setOz] = useState<number | null>(12);
  return (
    <div className="row" style={{ marginTop: 8, flexWrap: "nowrap" }}>
      <Stepper value={oz} onChange={setOz} step={2} min={1} max={64} unit="oz" />
      <button className="primary" disabled={!oz} onClick={() => oz && onAdd(oz)}>Add</button>
    </div>
  );
}
