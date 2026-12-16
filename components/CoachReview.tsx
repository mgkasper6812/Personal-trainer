"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import BackButton from "./BackButton";
import { api, localDate } from "@/lib/client";
import type { CoachReview } from "@/lib/coach-review";

type Res = { enabled: false } | { enabled: true; current: CoachReview | null; history: CoachReview[]; program: { title: string; startDate: string; blockWeeks: number } };
const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Mike's coach check-ins: the weekly review and the end-of-block plan, with changes he approves. */
export default function CoachReviewPage() {
  const today = localDate();
  const [d, setD] = useState<Res | null>(null);
  const [busy, setBusy] = useState<null | "week" | "block" | "apply" | "keep">(null);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [done, setDone] = useState("");
  const load = useCallback(async () => { try { setD(await api<Res>("/api/coach-review")); } catch (e) { setErr((e as Error).message); } }, []);
  useEffect(() => { load(); }, [load]);

  async function run(action: "write" | "apply" | "keep", extra: Record<string, unknown>, b: typeof busy) {
    setBusy(b); setErr(""); setDone("");
    try {
      await api("/api/coach-review", { body: { action, today, ...extra } });
      if (action === "apply") { setDone("Your program is updated. Today and your routines show the new plan."); setNote(""); }
      await load();
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }

  if (!d) return <main><BackButton fallback="/today" />{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;
  if (!d.enabled) return <main><BackButton fallback="/today" /><h1>Coach check-in</h1><p className="muted">Check-ins start once your program is set up.</p></main>;
  const r = d.current;

  return (
    <main className="coach-review">
      <BackButton fallback="/today" />
      <div className="eyebrow" style={{ marginTop: 6 }}>Your coach</div>
      <h1 style={{ margin: "2px 0 6px" }}>Check-in</h1>
      <p className="small muted" style={{ marginTop: 0 }}>Every week your coach reviews your workouts, lifts, weight trend, sleep and evenings, then suggests changes. At the end of each block it plans the next one. Nothing changes until you approve it.</p>
      {err && <p className="error">{err}</p>}
      {done && <p className="ok-text">{done}</p>}

      {r ? (
        <section className={`card cr-card ${r.status}`}>
          <div className="row between"><span className="eyebrow">{r.kind === "block" ? "Block review" : "Weekly check-in"} · {fmt(r.from)}–{fmt(r.to)}</span>
            {r.status !== "pending" && <span className={`pill ${r.status === "applied" ? "green" : ""}`}>{r.status === "applied" ? "Applied" : "Kept the plan"}</span>}</div>
          <h2 style={{ margin: "6px 0" }}>{r.headline}</h2>
          <p>{r.summary}</p>
          <dl className="cr-sections">
            <dt>Fat loss</dt><dd>{r.fatLoss}</dd>
            <dt>Training</dt><dd>{r.training}</dd>
            <dt>Recovery &amp; health</dt><dd>{r.recovery}</dd>
          </dl>
          {r.wins.length > 0 && <><h3>Wins</h3><ul>{r.wins.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {r.concerns.length > 0 && <><h3>Watch</h3><ul>{r.concerns.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {r.thisWeekFocus.length > 0 && <><h3>This week, focus on</h3><ul>{r.thisWeekFocus.map((x, i) => <li key={i}>{x}</li>)}</ul></>}

          <h3>{r.kind === "block" ? "Next block" : "Suggested changes"}</h3>
          {r.changes.length ? (
            <ol className="cr-changes">{r.changes.map((c, i) => <li key={i}><b>{c.title}</b><div className="small">{c.detail}</div><div className="small muted">Why: {c.why}</div></li>)}</ol>
          ) : <p className="small muted">{r.kind === "block" ? "Keep the same approach; the coach refreshes the routines and loads for the new block." : "No changes — the plan is working. Keep going."}</p>}

          {r.status === "pending" && (r.changes.length > 0 || r.kind === "block") && (<>
            <textarea rows={2} placeholder="Anything you'd change? e.g. 'No Saturday sessions', 'knee is cranky — go easy on lunges'" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="primary wide" style={{ marginTop: 8 }} disabled={!!busy} onClick={() => run("apply", { id: r.id, feedback: note }, "apply")}>
              {busy === "apply" ? <><span className="spinner" />Your coach is rewriting the plan… (about a minute)</> : r.kind === "block" ? `Start the next block${r.nextStart ? ` (${fmt(r.nextStart >= today ? r.nextStart : today)})` : ""}` : "Apply these changes"}</button>
            <button className="link wide" style={{ marginTop: 6 }} disabled={!!busy} onClick={() => run("keep", { id: r.id }, "keep")}>Keep my current plan</button>
          </>)}
        </section>
      ) : <p className="muted">No check-in yet. Your first one arrives Sunday afternoon, or ask for one now.</p>}

      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        <button style={{ flex: 1 }} disabled={!!busy} onClick={() => run("write", { kind: "week" }, "week")}>{busy === "week" ? <><span className="spinner" />Reviewing…</> : "Check in now"}</button>
        <button style={{ flex: 1 }} disabled={!!busy} onClick={() => { if (confirm("Review this whole block and plan the next one now?")) run("write", { kind: "block" }, "block"); }}>{busy === "block" ? <><span className="spinner" />Reviewing…</> : "Plan my next block"}</button>
      </div>
      <p className="small muted">Current plan: {d.program.title} · started {fmt(d.program.startDate)}. <Link href="/routines">Routines ›</Link></p>

      {d.history.length > 0 && (<>
        <div className="section-label" style={{ marginTop: 18 }}>Earlier check-ins</div>
        {d.history.map((h) => (
          <details key={h.id} className="card cr-old">
            <summary><b>{h.headline}</b> <span className="small muted">· {fmt(h.to)} · {h.status === "applied" ? "applied" : h.status === "kept" ? "kept plan" : "not answered"}</span></summary>
            <p className="small">{h.summary}</p>
            {h.changes.length > 0 && <ul className="small">{h.changes.map((c, i) => <li key={i}>{c.title}</li>)}</ul>}
          </details>
        ))}
      </>)}
    </main>
  );
}

/** On Today: the coach's latest check-in, until he's answered it. */
export function CoachCheckInCard() {
  const [r, setR] = useState<CoachReview | null>(null);
  useEffect(() => { api<Res>("/api/coach-review").then((x) => setR(x.enabled && x.current?.status === "pending" ? x.current : null), () => {}); }, []);
  if (!r) return null;
  return (
    <Link href="/coach-review" className="card cr-today">
      <span className="eyebrow">{r.kind === "block" ? "Block review · next block ready" : "Coach check-in"}</span>
      <b>{r.headline}</b>
      <span className="small muted">{r.changes.length ? `${r.changes.length} suggested change${r.changes.length === 1 ? "" : "s"} — tap to review` : "Tap to read it"} ›</span>
    </Link>
  );
}
