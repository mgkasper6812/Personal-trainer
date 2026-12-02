"use client";
import { useState } from "react";
import { api } from "@/lib/client";
import { getExercise } from "@/lib/exercises";
import { RECAP_TAGS, type Recap, type Session } from "@/lib/schedule";

const FEEL = ["Rough", "Meh", "Solid", "Good", "Great"];

/** How a practice went: Maicie rates it and taps what clicked; Dad adds one note. Saving marks it done. */
export default function RecapForm({ athleteId, session, mine, dadName = "Dad", onSaved }: {
  athleteId: string; session: Session; mine: boolean; dadName?: string; onSaved: (s: Session) => void;
}) {
  const r = session.recap;
  const [rating, setRating] = useState<number | null>(r?.rating ?? null);
  const [clicked, setClicked] = useState<string[]>(r?.clicked ?? []);
  const [note, setNote] = useState(r?.note ?? "");
  const [dadNote, setDadNote] = useState(r?.dadNote ?? "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const drills = [...new Set((session.plan?.exercises ?? []).map((e) => getExercise(e.exerciseId)?.name).filter((x): x is string => !!x))]
    .filter((n) => !/warm-up|arm care/i.test(n)).slice(0, 6);
  const tags = [...drills, ...RECAP_TAGS];
  async function save() {
    setBusy(true);
    const recap: Partial<Recap> = mine ? { rating, clicked, note } : { dadNote };
    try {
      const x = await api<{ session: Session }>(`/api/practice?athlete=${athleteId}`, { body: { action: "update", id: session.id, date: session.date, recap } });
      setSaved(true); onSaved(x.session);
    } catch { /* keep the form */ }
    setBusy(false);
  }
  return (
    <div className="recap">
      <div className="eyebrow">How did it go?</div>
      {mine ? (<>
        <div className="feel">
          {FEEL.map((f, i) => <button key={f} className={rating === i + 1 ? "on" : ""} onClick={() => { setRating(i + 1); setSaved(false); }}>{f}</button>)}
        </div>
        <div className="small muted" style={{ margin: "10px 0 6px" }}>What clicked?</div>
        <div className="chips">
          {tags.map((t) => { const on = clicked.includes(t); return <button key={t} className={`chip ${on ? "on" : ""}`} onClick={() => { setClicked(on ? clicked.filter((x) => x !== t) : [...clicked, t]); setSaved(false); }}>{t}</button>; })}
        </div>
        <input style={{ marginTop: 8 }} placeholder="A cue that worked (optional)" value={note} onChange={(e) => { setNote(e.target.value); setSaved(false); }} />
        {r?.dadNote && <p className="small" style={{ marginBottom: 0 }}><b>{dadName}:</b> {r.dadNote}</p>}
      </>) : (<>
        {r?.rating || r?.clicked.length || r?.note ? (
          <p className="small" style={{ marginTop: 6 }}>{r.rating ? <b>{FEEL[r.rating - 1]}. </b> : null}{r.clicked.length ? `Clicked: ${r.clicked.join(", ")}. ` : ""}{r.note ? `“${r.note}”` : ""}</p>
        ) : <p className="small muted" style={{ marginTop: 6 }}>She hasn&apos;t rated it yet.</p>}
        <input placeholder="Your note — what you saw, what to work on next" value={dadNote} onChange={(e) => { setDadNote(e.target.value); setSaved(false); }} />
      </>)}
      <button className="primary wide" style={{ marginTop: 10 }} disabled={busy || saved || (mine && !rating && !clicked.length && !note)} onClick={save}>
        {busy ? "Saving…" : saved ? "Saved ✓" : "Save recap"}</button>
    </div>
  );
}
