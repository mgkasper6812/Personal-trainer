"use client";
import { useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";

const SLEEP = [["<6", 5.5], ["6–7", 6.5], ["7–8", 7.5], ["8+", 8.5]] as const;
const ENERGY = ["😴", "😕", "🙂", "😀", "⚡"];
const SORE = ["Fresh", "A little", "Some", "Sore", "Very"];

/** Three taps before she starts (sleep, energy, sore). Shown only on her side, only if she hasn't checked in today. */
export default function QuickCheckIn() {
  const [need, setNeed] = useState(false);
  const [v, setV] = useState<{ sleepHours?: number; energy?: number; soreness?: number }>({});
  const [saved, setSaved] = useState(false);
  const date = localDate();
  useEffect(() => {
    api<{ checkIn: unknown; role: string }>(`/api/checkin?date=${date}`).then((r) => setNeed(!r.checkIn && r.role === "athlete"), () => {});
  }, [date]);
  useEffect(() => {
    if (v.sleepHours != null && v.energy != null && v.soreness != null && !saved) {
      setSaved(true);
      api("/api/checkin", { body: { date, ...v, pain: false } }).catch(() => setSaved(false));
    }
  }, [v, saved, date]);
  if (!need) return null;
  if (saved) return <p className="small muted qc-done">✓ Checked in. Something hurts? <a href="/today?checkin=1">Tell the app</a></p>;
  return (
    <div className="qc">
      <b className="small">Quick check-in · 3 taps</b>
      <div className="qc-row"><span>Sleep</span><div>{SLEEP.map(([l, h]) => <button key={l} className={v.sleepHours === h ? "on" : ""} onClick={() => setV({ ...v, sleepHours: h })}>{l}</button>)}</div></div>
      <div className="qc-row"><span>Energy</span><div>{ENERGY.map((e, i) => <button key={e} aria-label={`Energy ${i + 1} of 5`} className={v.energy === i + 1 ? "on" : ""} onClick={() => setV({ ...v, energy: i + 1 })}>{e}</button>)}</div></div>
      <div className="qc-row"><span>Sore</span><div>{SORE.map((l, i) => <button key={l} className={v.soreness === i + 1 ? "on" : ""} onClick={() => setV({ ...v, soreness: i + 1 })}>{l}</button>)}</div></div>
      <a href="/today?checkin=1" className="small">Something hurts? Do the full check-in</a>
    </div>
  );
}
