"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import BackButton from "./BackButton";
import { api, localDate } from "@/lib/client";
import { BENCH_NOTE, fmtNum, levelPos, levelStatus, type MetricView } from "@/lib/numbers";
import type { Badge, Progress } from "@/lib/numbers-data";
import { LineChart, NumberInput } from "./ui";
import RadarImport from "./RadarImport";
import { Sheet } from "./ScheduleEditor";
import { METRIC_TIPS } from "@/lib/metric-tips";
import { getExercise } from "@/lib/exercises";
import { ClipSheet, ClipThumb, useClips } from "./Clips";
import type { Clip } from "@/lib/clips";
import type { AthleteProfile } from "@/lib/types";

export type NumbersRes = {
  self: boolean; viewerRole: "parent" | "athlete";
  athlete: { id: string; name: string; position: string; secondary: string[]; gradYear: number | null; bats: string | null; throws: string | null;
    targetLevel: "open" | "D1" | "D2" | "D3" | null; recruiting: AthleteProfile["recruiting"] | null;
    season: { phase: string; inSeason: boolean; endsIn: number | null; next: { name: string; start: string } | null } };
  metrics: MetricView[]; progress: Progress; events: { name: string; date: string }[]; allEvents: { name: string; date: string }[];
  recaps: { id: string; date: string; title: string; rating: number | null; clicked: string[]; note: string; dadNote: string }[];
  share: string | null;
};
const FEEL = ["Rough", "Meh", "Solid", "Good", "Great"];
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const daysTo = (d: string) => Math.round((Date.parse(`${d}T12:00:00`) - Date.parse(`${localDate()}T12:00:00`)) / 86400000);
const val = (m: MetricView, v: number | null) => (v == null ? "–" : `${fmtNum(v, m.decimals)}${m.unit === "s" ? "s" : m.unit === "in" ? "″" : ""}`);

function Change({ m }: { m: MetricView }) {
  if (m.change == null || m.change === 0) return null;
  const good = m.lower ? m.change < 0 : m.change > 0;
  return <span className={`chg ${good ? "up" : "down"}`}>{good ? "▲" : "▼"} {fmtNum(Math.abs(m.change), m.decimals)}</span>;
}

/** Her player card: who she is, the next event, streak, and headline numbers. */
export function PlayerCard({ d, compact }: { d: NumbersRes; compact?: boolean }) {
  const a = d.athlete;
  const next = d.events[0];
  const head = d.metrics.filter((m) => ["batSpeed", "teeEV", "homeToFirst", "throwVelo"].includes(m.key)).filter((m) => m.best != null || !compact).slice(0, 4);
  const bt = [a.bats && `B ${a.bats}`, a.throws && `T ${a.throws}`].filter(Boolean).join(" / ");
  return (
    <section className="player-card">
      <div className="pc-top">
        <div>
          <div className="pc-name">{a.name}</div>
          <div className="pc-meta">{[a.position, a.gradYear && `Class of ${a.gradYear}`, bt].filter(Boolean).join(" · ")}</div>
        </div>
        {d.progress.streak > 0 && <div className="pc-streak"><b>{d.progress.streak}</b><span>week{d.progress.streak === 1 ? "" : "s"}<br />streak</span></div>}
      </div>
      {a.season && <div className="pc-season">{a.season.phase}{!a.season.inSeason && a.season.next && a.season.endsIn != null ? ` · ${a.season.next.name} in ${Math.round(a.season.endsIn / 7)} wk` : a.season.inSeason && a.season.endsIn != null ? ` · ${a.season.endsIn} days left` : ""}</div>}
      {next && (
        <div className="pc-count"><b>{daysTo(next.date) === 0 ? "Today" : `${daysTo(next.date)} day${daysTo(next.date) === 1 ? "" : "s"}`}</b> to {next.name} · {short(next.date)}</div>
      )}
      {head.length > 0 ? (
        <div className="pc-stats">
          {head.map((m) => (
            <div key={m.key} className="pc-stat">
              <b>{fmtNum(m.best, m.decimals)}</b><span>{m.short} <i>{m.unit === "in" ? "in" : m.unit}</i></span><Change m={m} />
            </div>
          ))}
        </div>
      ) : <p className="pc-empty">Log bat speed, exit velo or sprint times and they show up here.</p>}
      <div className="pc-week">This week: <b>{d.progress.thisWeek}</b> of {d.progress.weekGoal} training days</div>
    </section>
  );
}

export function usePlayerCard(user: string | null, enabled: boolean) {
  const [d, setD] = useState<NumbersRes | null>(null);
  useEffect(() => {
    if (!enabled) return;
    api<NumbersRes>(`/api/numbers?today=${localDate()}${user ? `&user=${user}` : ""}`).then(setD, () => {});
  }, [user, enabled]);
  return d;
}

function MetricCard({ m, canEdit, onGoal, video, onVideo, target }: { m: MetricView; canEdit: boolean; onGoal: (v: number | null) => void; video?: Clip; onVideo?: (c: Clip) => void; target?: string | null }) {
  const [edit, setEdit] = useState(false);
  const [g, setG] = useState<number | null>(m.goal);
  const st = levelStatus(m, m.best);
  const goalLeft = m.goal != null && m.best != null ? Math.round((m.lower ? m.best - m.goal : m.goal - m.best) * 100) / 100 : null;
  return (
    <section className="card metric">
      <div className="row between" style={{ alignItems: "baseline" }}>
        <span className="eyebrow">{m.label}</span>
        {m.bestDate ? <span className="small muted">Best {short(m.bestDate)}</span> : m.baseline != null ? <span className="small muted">From setup</span> : null}
      </div>
      <div className="row" style={{ gap: 10, alignItems: "baseline", margin: "2px 0 6px" }}>
        <b className="display big-num">{fmtNum(m.best, m.decimals)}</b><span className="muted">{m.unit}</span><Change m={m} />
      </div>
      {m.levels && (
        <div className="levels">
          <div className="lv-bar">
            {m.levels.map((l) => <span key={l.label} className={`lv ${st?.reached?.label === l.label ? "hit" : ""}`}>{l.label}</span>)}
            {m.best != null && <i className="lv-dot" style={{ left: `${levelPos(m, m.best) * 100}%` }} />}
          </div>
          <div className="small muted lv-ranges">{m.levels.map((l) => `${l.label} ${fmtNum(l.lo, m.decimals)}${l.hi != null ? `–${fmtNum(l.hi, m.decimals)}` : "+"}`).join(" · ")}</div>
          {m.best != null && st && <div className="small" style={{ marginTop: 4 }}>
            {st.reached ? <>In the <b>{st.reached.label}</b> range. </> : null}
            {st.next ? <>{fmtNum(st.gap, m.decimals)} {m.unit} to {st.next.label}.</> : <>Top of the chart.</>}
          </div>}
          {m.best != null && <TargetLine m={m} target={target} />}
        </div>
      )}
      <div className="goal-row">
        {edit ? (
          <div className="row" style={{ gap: 8, flexWrap: "nowrap", width: "100%" }}>
            <NumberInput aria-label={`${m.label} goal`} value={g} decimals={m.decimals} onChange={setG} placeholder={`Goal (${m.unit})`} />
            <button className="primary" onClick={() => { onGoal(g); setEdit(false); }}>Save</button>
            {m.goal != null && <button onClick={() => { onGoal(null); setG(null); setEdit(false); }}>Clear</button>}
          </div>
        ) : (<>
          <span className="small">{m.goal != null ? <>Goal <b>{val(m, m.goal)}</b>{goalLeft != null ? (goalLeft <= 0 ? " · reached ✓" : ` · ${fmtNum(goalLeft, m.decimals)} to go`) : ""}</> : <span className="muted">No goal yet</span>}</span>
          {canEdit && <button className="link small" onClick={() => setEdit(true)}>{m.goal != null ? "Change" : "Set a goal"}</button>}
        </>)}
      </div>
      {m.points.length >= 2 && <LineChart points={m.points.map((p) => ({ x: p.date, y: p.v }))} unit={m.unit} lowerIsBetter={m.lower} />}
      {video && onVideo && <div className="metric-video"><ClipThumb c={video} onClick={() => onVideo(video)} /><span className="small"><b>Best on video</b><br /><span className="muted">See what {fmtNum(video.value, m.decimals)} {m.unit} looks like.</span></span></div>}
      {m.best == null && <p className="small muted" style={{ margin: "4px 0 0" }}>Not logged yet — record it in a workout, on Test Day, or as a Pocket Radar session.</p>}
      <Tips k={m.key} />
    </section>
  );
}

/** Distance to the level they're aiming for (e.g. D1), when it's on this chart and not already the next step. */
function TargetLine({ m, target }: { m: MetricView; target?: string | null }) {
  const lv = target && target !== "open" ? m.levels?.find((l) => l.label === target) : null;
  if (!lv || m.best == null) return null;
  const st = levelStatus(m, m.best);
  if (st?.reached?.label === lv.label) return <div className="small target-line">✓ In the {lv.label} range — her target</div>;
  if (st?.next?.label === lv.label) return null;
  const gap = Math.round(Math.abs((m.lower ? m.best - (lv.hi ?? lv.lo) : lv.lo - m.best)) * 100) / 100;
  return <div className="small target-line">Target {lv.label}: {fmtNum(gap, m.decimals)} {m.unit} to go</div>;
}

function Tips({ k }: { k: MetricView["key"] }) {
  const t = METRIC_TIPS[k];
  if (!t) return null;
  return (
    <details className="tips">
      <summary>How to improve</summary>
      <div className="tips-h">In the test</div>
      <ul>{t.test.map((x) => <li key={x}>{x}</li>)}</ul>
      <div className="tips-h">Train it</div>
      <ul>{t.train.map((x) => (
        <li key={x.text}>{x.text}
          <div className="tips-ex">{x.ids.map((id) => getExercise(id)).filter(Boolean).map((e) => <span key={e!.id} className="chip">{e!.name}</span>)}</div>
        </li>
      ))}</ul>
      {t.caution && <p className="small warn" style={{ margin: "6px 0" }}>{t.caution}</p>}
      <div className="tips-src small muted">Sources: {t.sources.map((x, i) => <span key={x.url}>{i ? " · " : ""}<a href={x.url} target="_blank" rel="noreferrer">{x.label}</a></span>)}</div>
    </details>
  );
}

function Badges({ list }: { list: Badge[] }) {
  const earned = list.filter((b) => b.earned);
  return (
    <section className="card">
      <div className="row between"><span className="eyebrow">Badges</span><span className="small muted">{earned.length}/{list.length}</span></div>
      <div className="badges">
        {list.map((b) => (
          <div key={b.id} className={`badge ${b.earned ? "on" : ""}`} title={b.detail}>
            <span className="badge-icon">{b.earned ? "★" : "☆"}</span><b>{b.label}</b><span>{b.detail}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Events({ d, onSave }: { d: NumbersRes; onSave: (e: { name: string; date: string }[]) => void }) {
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const today = localDate();
  return (
    <section className="card">
      <span className="eyebrow">Tournaments & showcases</span>
      {!d.events.length && <p className="small muted">Add the next tournament or showcase to start a countdown.</p>}
      {d.events.map((e) => (
        <div key={e.name + e.date} className="ev-row">
          <b className="ev-days">{daysTo(e.date)}<span>days</span></b>
          <span style={{ flex: 1 }}><b>{e.name}</b><span className="small muted" style={{ display: "block" }}>{new Date(`${e.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</span></span>
          <button className="link small" aria-label={`Remove ${e.name}`} onClick={() => onSave(d.allEvents.filter((x) => !(x.name === e.name && x.date === e.date)))}>✕</button>
        </div>
      ))}
      <div className="row" style={{ gap: 6, flexWrap: "nowrap", marginTop: 10 }}>
        <input placeholder="Event name" value={name} onChange={(e) => setName(e.target.value)} style={{ flex: 1.4 }} />
        <input type="date" aria-label="Event date" min={today} value={date} onChange={(e) => setDate(e.target.value)} style={{ flex: 1 }} />
        <button className="primary" disabled={!name.trim() || !date} onClick={() => { onSave([...d.allEvents, { name, date }]); setName(""); setDate(""); }}>Add</button>
      </div>
    </section>
  );
}

export function recruitingText(d: NumbersRes) {
  const a = d.athlete;
  const lines = d.metrics.filter((m) => m.best != null).map((m) => `${m.label}: ${val(m, m.best)}${m.unit === "mph" ? " mph" : ""}${m.bestDate ? ` (${short(m.bestDate)})` : ""}`);
  const r = a.recruiting ?? {};
  const pos = [a.position, ...(a.secondary ?? [])].filter(Boolean).join("/");
  const info = [r.heightIn ? `${Math.floor(r.heightIn / 12)}'${r.heightIn % 12}"` : "", r.gpa ? `GPA ${r.gpa}` : "", r.testScores ?? ""].filter(Boolean).join(" · ");
  const teams = [r.travelTeam && `${r.travelTeam}${r.travelNumber ? ` #${r.travelNumber}` : ""}`, r.hsTeam && `${r.hsTeam}${r.hsNumber ? ` #${r.hsNumber}` : ""}`].filter(Boolean).join(" · ");
  return [`${a.name}${a.gradYear ? ` — Class of ${a.gradYear}` : ""}${pos ? ` · ${pos}` : ""}${a.bats ? ` · Bats ${a.bats}/Throws ${a.throws}` : ""}`, info, teams, ...lines].filter(Boolean).join("\n");
}

function Recruiting({ d, highlights, onShare }: { d: NumbersRes; highlights: number; onShare: (on: boolean) => void }) {
  const [copied, setCopied] = useState("");
  const link = d.share ? `${typeof window !== "undefined" ? window.location.origin : ""}/n/${d.share}` : null;
  const copy = async (t: string, what: string) => { try { await navigator.clipboard.writeText(t); setCopied(what); setTimeout(() => setCopied(""), 2000); } catch { setCopied("error"); } };
  return (
    <section className="card">
      <span className="eyebrow">For recruiting emails</span>
      <pre className="recruit-text">{recruitingText(d)}</pre>
      <button className="wide" onClick={() => copy(recruitingText(d), "text")}>{copied === "text" ? "Copied ✓" : "Copy numbers"}</button>
      <div style={{ height: 10 }} />
      {link ? (<>
        <p className="small muted" style={{ margin: "0 0 6px" }}>Anyone with this link sees her numbers card (name, class, position, numbers{highlights ? `, and ${highlights} highlight clip${highlights > 1 ? "s" : ""}` : ""} — nothing else).</p>
        <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
          <button style={{ flex: 1 }} onClick={() => copy(link, "link")}>{copied === "link" ? "Link copied ✓" : "Copy share link"}</button>
          <button className="link danger-text" onClick={() => onShare(false)}>Turn off</button>
        </div>
      </>) : <button className="link" onClick={() => onShare(true)}>Make a share link for coaches</button>}
    </section>
  );
}

/** Enter test results on the day they happened — a showcase, ODM testing, last spring's numbers. */
function TestSheet({ metrics, onClose, onSave }: { metrics: MetricView[]; onClose: () => void; onSave: (b: { date: string; name: string; values: Record<string, number> }) => Promise<void> }) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const [vals, setVals] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const values = Object.fromEntries(Object.entries(vals).filter(([, v]) => v != null && v > 0)) as Record<string, number>;
  return (
    <Sheet title="Test results" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>Saved on the day they were recorded, so her charts show the progress since.</p>
      <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
        <label className="small" style={{ flex: 1 }}>Date<input type="date" max={localDate()} value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="small" style={{ flex: 1.3 }}>Where / what<input placeholder="e.g. ODM testing" value={name} onChange={(e) => setName(e.target.value)} /></label>
      </div>
      {metrics.map((m) => (
        <label key={m.key} className="test-row small"><span>{m.label} <span className="muted">({m.unit})</span></span>
          <NumberInput aria-label={m.label} value={vals[m.key] ?? null} decimals={m.decimals} onChange={(v) => setVals((x) => ({ ...x, [m.key]: v }))} /></label>
      ))}
      {err && <p className="error">{err}</p>}
      <button className="primary wide" style={{ marginTop: 12 }} disabled={busy || !date || !Object.keys(values).length}
        onClick={async () => { setBusy(true); setErr(""); try { await onSave({ date, name, values }); onClose(); } catch (e) { setErr((e as Error).message); setBusy(false); } }}>
        {busy ? "Saving…" : `Save ${Object.keys(values).length || ""} result${Object.keys(values).length === 1 ? "" : "s"}`}</button>
    </Sheet>
  );
}

export default function Numbers({ viewUser }: { viewUser: string | null }) {
  const [d, setD] = useState<NumbersRes | null>(null);
  const [err, setErr] = useState("");
  const [radar, setRadar] = useState(false);
  const [test, setTest] = useState(false);
  const clips = useClips(viewUser ?? undefined);
  const [clip, setClip] = useState<Clip | null>(null);
  const [openMetric, setOpenMetric] = useState<string | null>(null);
  const [badges, setBadges] = useState(false);
  const [tab, setTab] = useState<"numbers" | "strength" | "habits">("numbers");
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t === "strength" || t === "habits") setTab(t); }, []);
  const pickTab = (t: "numbers" | "strength" | "habits") => { setTab(t); const u = new URL(window.location.href); u.searchParams.set("tab", t); window.history.replaceState(null, "", u.toString()); };
  const q = viewUser ? `?user=${viewUser}` : "";
  const load = useCallback(() => api<NumbersRes>(`/api/numbers?today=${localDate()}${viewUser ? `&user=${viewUser}` : ""}`).then(setD, (e) => setErr(e.message)), [viewUser]);
  useEffect(() => { load(); }, [load]);
  const post = async (b: Record<string, unknown>) => { try { await api(`/api/numbers${q}`, { body: b }); load(); } catch (e) { setErr((e as Error).message); } };
  if (!d) return <main>{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;
  const withData = d.metrics.filter((m) => m.best != null);
  const bestVideo = (m: MetricView) => (clips.data?.clips ?? []).filter((c) => c.metric === m.key && c.value != null)
    .sort((a, b) => (m.lower ? a.value! - b.value! : b.value! - a.value!))[0];
  const highlights = (clips.data?.clips ?? []).filter((c) => c.highlight).length;
  const empty = d.metrics.filter((m) => m.best == null);
  return (
    <main>
      {!d.self && <BackButton fallback="/family" />}
      <div className="row between" style={{ marginBottom: 10 }}>
        <h1 style={{ margin: 0 }}>{d.self ? "Progress" : `${d.athlete.name}'s progress`}</h1>
        {tab === "numbers" && <Link href={`/progress${q}`} className="small">Records ›</Link>}
      </div>
      <div className="seg-tabs" role="tablist">
        {(["numbers", "strength", "habits"] as const).map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => pickTab(t)}>{t === "numbers" ? "Numbers" : t === "strength" ? "Strength" : "Habits"}</button>
        ))}
      </div>
      {err && <p className="error">{err}</p>}

      {tab === "numbers" && (<>
        <div className="row" style={{ gap: 8, margin: "12px 0" }}>
          <button className="small" style={{ flex: 1 }} onClick={() => setTest(true)}>+ Test results</button>
          <button className="small" style={{ flex: 1 }} onClick={() => setRadar(true)}>+ Pocket Radar</button>
        </div>
        <div className="num-tiles">
          {[...withData, ...empty].map((m) => {
            const st = levelStatus(m, m.best);
            const goalLeft = m.goal != null && m.best != null ? Math.round((m.lower ? m.best - m.goal : m.goal - m.best) * 100) / 100 : null;
            return (
              <button key={m.key} className={`num-tile ${m.best == null ? "empty" : ""}`} onClick={() => setOpenMetric(m.key)}>
                <span className="nt-label">{m.short}</span>
                <span className="nt-val"><b>{fmtNum(m.best, m.decimals)}</b>{m.best != null && <small>{m.unit}</small>}</span>
                <Spark pts={m.points.map((x) => x.v)} lower={m.lower} />
                <span className="nt-sub">{m.best == null ? "No reading yet" : goalLeft != null && goalLeft > 0 ? `${fmtNum(goalLeft, m.decimals)} to goal` : goalLeft != null ? "Goal hit ✓" : st?.reached ? `${st.reached.label} range` : "Below range"}</span>
              </button>
            );
          })}
        </div>
        <p className="small muted">{BENCH_NOTE}</p>
      </>)}

      {tab === "strength" && <Strength q={q} />}
      {tab === "habits" && (<>
        <Habits q={q} />
        <Badges list={d.progress.badges} />
      </>)}

      {test && <TestSheet metrics={d.metrics} onClose={() => setTest(false)} onSave={async (b) => { await api(`/api/numbers${q}`, { body: { action: "test", ...b } }); load(); }} />}
      {radar && <RadarImport title="Pocket Radar session" action="Save session" onClose={() => setRadar(false)}
        onDone={async (readings, kind) => { await api("/api/radar", { body: { action: "save", kind, readings, date: localDate(), ...(viewUser ? { user: viewUser } : {}) } }); load(); }} />}
      {openMetric && (() => { const m = d.metrics.find((x) => x.key === openMetric)!; return (
        <Sheet title={m.label} onClose={() => setOpenMetric(null)}>
          <MetricCard m={m} canEdit onGoal={(v) => post({ action: "goal", key: m.key, value: v })} video={bestVideo(m)} onVideo={setClip} target={d.athlete.targetLevel} />
        </Sheet>); })()}
      {badges && <Sheet title="Badges" onClose={() => setBadges(false)}><Badges list={d.progress.badges} /></Sheet>}
      {clip && <ClipSheet clip={clip} q={clips.q} canEdit onClose={() => setClip(null)} onChanged={() => clips.load()} />}
    </main>
  );
}

/** Tournaments & showcases (shown on her Week): loads and saves on its own. */
export function EventsCard({ viewUser }: { viewUser?: string }) {
  const [d, setD] = useState<NumbersRes | null>(null);
  const q = viewUser ? `?user=${viewUser}` : "";
  const load = useCallback(() => api<NumbersRes>(`/api/numbers?today=${localDate()}${viewUser ? `&user=${viewUser}` : ""}`).then(setD, () => {}), [viewUser]);
  useEffect(() => { load(); }, [load]);
  if (!d) return null;
  return <Events d={d} onSave={async (events) => { await api(`/api/numbers${q}`, { body: { action: "events", events } }); load(); }} />;
}

/** Her highlight videos and best clips, plus the way to make a new one and to see every clip. */
export function HighlightsAndClips({ clips, q, onChanged, hideAll }: { clips: Clip[]; q: string; onChanged: () => void; hideAll?: boolean }) {
  const [open, setOpen] = useState<Clip | null>(null);
  const reels = clips.filter((c) => c.kind === "reel");
  const kept = clips.filter((c) => c.kind !== "reel" && (c.highlight || c.starred || c.keep)).slice(0, 9);
  return (<>
    <div className="section-label row between"><span>Highlights &amp; clips</span>{!hideAll && <Link href={`/clips${q}`} className="small">All clips ({clips.length}) ›</Link>}</div>
    <section className="card">
      <Link href={`/clips/reel${q}`} className="button wide primary">Make a highlight video</Link>
      {reels.length > 0 && <><div className="field-label" style={{ marginTop: 12 }}>Highlight videos</div>
        <div className="clip-grid">{reels.map((c) => <ClipThumb key={c.id} c={c} onClick={() => setOpen(c)} />)}</div></>}
      {kept.length > 0 && <><div className="field-label" style={{ marginTop: 12 }}>Best &amp; starred clips</div>
        <div className="clip-grid">{kept.map((c) => <ClipThumb key={c.id} c={c} onClick={() => setOpen(c)} />)}</div></>}
      {!reels.length && !kept.length && <p className="small muted" style={{ marginBottom: 0 }}>Clips live on each workout&rsquo;s page (Week). Star the good ones and they show up here.</p>}
    </section>
    {open && <ClipSheet clip={open} q={q} canEdit onClose={() => setOpen(null)} onChanged={() => onChanged()} />}
  </>);
}

/** A tiny trend line for a number tile (up is better unless lower is better). */
function Spark({ pts, lower }: { pts: number[]; lower?: boolean }) {
  if (pts.length < 2) return <span className="spark-empty" />;
  const lo = Math.min(...pts), hi = Math.max(...pts), r = hi - lo || 1;
  const xy = pts.map((v, i) => `${(i / (pts.length - 1)) * 100},${lower ? 2 + ((v - lo) / r) * 16 : 18 - ((v - lo) / r) * 16}`).join(" ");
  return <svg className="spark" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden><polyline points={xy} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" /></svg>;
}

type StrengthRes = { lifts: { id: string; name: string; best: number; latest: number; change: number | null; sessions: number; points: { date: string; v: number }[]; topWeight: number | null }[]; weeks: { monday: string; count: number; byType: Record<string, number> }[]; streak: number };
function useStrength(q: string) {
  const [d, setD] = useState<StrengthRes | null>(null);
  useEffect(() => { api<StrengthRes>(`/api/strength${q}${q ? "&" : "?"}today=${localDate()}`).then(setD, () => setD({ lifts: [], weeks: [], streak: 0 })); }, [q]);
  return d;
}

/** Estimated max for each lift she logs (Spencer's sessions and her own), trending. */
function Strength({ q }: { q: string }) {
  const d = useStrength(q);
  if (!d) return <p className="muted"><span className="spinner" />Loading…</p>;
  if (!d.lifts.length) return <p className="muted" style={{ marginTop: 14 }}>Log a few lifting sessions (Spencer&rsquo;s plan or your own) and each lift&rsquo;s estimated max shows up here, with its trend.</p>;
  return (
    <section style={{ marginTop: 12 }}>
      <p className="small muted" style={{ margin: "0 0 8px" }}>Estimated 1-rep max from her heaviest set each session.</p>
      <div className="num-tiles">
        {d.lifts.map((l) => (
          <div key={l.id} className="num-tile">
            <span className="nt-label">{l.name}</span>
            <span className="nt-val"><b>{Math.round(l.latest)}</b><small>lb est.</small></span>
            <Spark pts={l.points.map((p) => p.v)} />
            <span className="nt-sub">{l.change != null && l.change !== 0 ? `${l.change > 0 ? "+" : ""}${Math.round(l.change)} lb` : `${l.sessions} session${l.sessions === 1 ? "" : "s"}`}{l.best > l.latest ? ` · best ${Math.round(l.best)}` : ""}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

const TYPE_LABEL: Record<string, string> = { sp: "Spencer at home", gym: "Gym with Spencer", practice: "Practice with Dad", lesson: "Lessons", team: "Team practice", own: "Own sessions", other: "Other workouts" };
/** Sessions per week over 8 weeks, by type, and her streak. */
function Habits({ q }: { q: string }) {
  const d = useStrength(q);
  if (!d) return <p className="muted"><span className="spinner" />Loading…</p>;
  const max = Math.max(4, ...d.weeks.map((w) => w.count));
  const types = [...new Set(d.weeks.flatMap((w) => Object.keys(w.byType)))];
  return (
    <section className="card" style={{ marginTop: 12 }}>
      <div className="row between"><b>Sessions per week</b><span className="small muted">{d.streak ? `${d.streak}-week streak of 3+` : "Streak: 3+ sessions a week"}</span></div>
      <div className="hab-chart">
        {d.weeks.map((w) => (
          <div key={w.monday} className="hab-col" title={`${w.count} sessions`}>
            <span className="hab-n">{w.count || ""}</span>
            <div className="hab-bar" style={{ height: `${(w.count / max) * 100}%` }}>
              {types.map((t) => w.byType[t] ? <i key={t} className={`t-${t}`} style={{ flex: w.byType[t] }} /> : null)}
            </div>
            <span className="hab-l">{new Date(`${w.monday}T12:00:00`).toLocaleDateString(undefined, { month: "numeric", day: "numeric" })}</span>
          </div>
        ))}
      </div>
      <div className="hab-key">{types.map((t) => <span key={t}><i className={`t-${t}`} />{TYPE_LABEL[t] ?? t}</span>)}</div>
    </section>
  );
}
