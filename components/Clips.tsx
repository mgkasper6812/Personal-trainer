"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";
import { clipFile, grabFrames, shareFile } from "@/lib/clip-client";
import { ALL_CLIP_KINDS, CLIP_KINDS, CLIP_KIND_LABEL, clipHome, KEEP_DAYS, clipTitle, metricsForKind, playSrc, posterSrc, type Clip, type ClipKind } from "@/lib/clips";
import { METRIC_BY_KEY, fmtNum } from "@/lib/numbers";
import BackButton from "./BackButton";
import ClipPlayer, { type PlayerHandle } from "./ClipPlayer";
import RecordButton from "./ClipRecorder";
import { Sheet } from "./ScheduleEditor";
import { NumberInput } from "./ui";

type ClipsData = { athlete: { id: string; name: string }; clips: Clip[]; share: string | null; storage: string | null };

export function useClips(athleteId?: string) {
  const [data, setData] = useState<ClipsData | null>(null);
  const q = athleteId ? `?user=${athleteId}` : "";
  const load = useCallback(() => api<ClipsData>(`/api/clips${q}`).then(setData, () => {}), [q]);
  useEffect(() => { load(); }, [load]);
  return { data, load, q };
}

const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
export function clipValue(c: Clip) {
  const m = c.metric ? METRIC_BY_KEY.get(c.metric) : null;
  return m && c.value != null ? `${fmtNum(c.value, m.decimals)} ${m.unit}` : null;
}

export function ClipThumb({ c, onClick, selected, share }: { c: Clip; onClick: () => void; selected?: boolean; share?: string }) {
  const v = clipValue(c);
  return (
    <button className={`clip-thumb ${selected ? "sel" : ""}`} onClick={onClick}>
      <img src={posterSrc(c, share)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} />
      <span className="clip-tags">{c.starred && <i>★</i>}{c.highlight && <i>HL</i>}</span>
      {v && <span className="clip-val">{v}</span>}
      <span className="clip-cap"><b>{clipTitle(c)}</b><span>{dateLabel(c.date)}</span></span>
    </button>
  );
}

/** One clip: the player plus tags, radar reading, star/highlight, album, coach notes. */
export function ClipSheet({ clip, q, canEdit, onClose, onChanged }: { clip: Clip; q: string; canEdit: boolean; onClose: () => void; onChanged: (c: Clip | null) => void }) {
  const [c, setC] = useState(clip);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const m = c.metric ? METRIC_BY_KEY.get(c.metric) : null;

  async function patch(p: Partial<Clip>) {
    setC((x) => ({ ...x, ...p })); setErr("");
    try { const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: { action: "update", id: c.id, ...p } }); setC(r.clip); onChanged(r.clip); }
    catch (e) { setErr((e as Error).message); }
  }
  async function review() {
    setBusy("review"); setErr("");
    try {
      const images = await grabFrames(c);
      const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: { action: "review", id: c.id, images } });
      setC(r.clip); onChanged(r.clip);
    } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }
  async function prepare() {
    setBusy("file"); setErr("");
    try { setFile(await clipFile(c)); } catch (e) { setErr((e as Error).message); }
    setBusy(null);
  }
  async function remove() {
    if (!confirm("Delete this clip from the app? (Anything in the shared album stays there.)")) return;
    try { await api(`/api/clips${q}`, { body: { action: "remove", id: c.id } }); onChanged(null); onClose(); } catch (e) { setErr((e as Error).message); }
  }
  const daysLeft = c.expiresAt ? Math.max(0, Math.ceil((Date.parse(c.expiresAt) - Date.now()) / 86400000)) : null;

  return (
    <Sheet title={clipTitle(c)} onClose={onClose}>
      {clipHome(c) && <Link href={`${clipHome(c)}${q ? q : ""}`} className="small" style={{ display: "block", margin: "-4px 0 8px" }}>{c.sessionId?.startsWith("gym:") ? "From gym with Spencer" : c.sessionId?.startsWith("sp:") ? "From Spencer's plan" : "From practice with Dad"} · open the workout ›</Link>}
      <p className="small muted" style={{ marginTop: -6 }}>{dateLabel(c.date)}{clipValue(c) ? ` · ${m!.short} ${clipValue(c)}` : ""}</p>
      <ClipPlayer src={playSrc(c)} poster={posterSrc(c)} mark={c.mark} onMark={canEdit ? (t) => patch({ mark: t }) : undefined} />

      <div className="row" style={{ gap: 8, marginTop: 10 }}>
        <button className={`chip ${c.starred ? "on" : ""}`} disabled={!canEdit} onClick={() => patch({ starred: !c.starred })}>{c.starred ? "★ Starred" : "☆ Star"}</button>
        <button className={`chip ${c.highlight ? "on" : ""}`} disabled={!canEdit} onClick={() => patch({ highlight: !c.highlight })}>{c.highlight ? "✓ Highlight" : "+ Highlight"}</button>
        <Link className="chip" href={`/clips/compare?a=${c.id}${q.replace("?", "&")}`}>Compare</Link>
      </div>
      <p className="small muted" style={{ margin: "6px 0 0" }}>
        {c.keep ? "Kept in the app for good" + (c.starred ? " (starred)." : c.highlight ? " (highlight)." : " — her best on video for this number.")
          : `Leaves the app in ${daysLeft} day${daysLeft === 1 ? "" : "s"} — star it to keep it. The shared album keeps it either way.`}
        {c.highlight ? " Highlights show on her recruiting link when it's on." : ""}
      </p>

      {canEdit && (<>
        <div className="field-label" style={{ marginTop: 14 }}>What it is</div>
        <div className="chips">{CLIP_KINDS.map((k) => <button key={k} className={`chip ${c.kind === k ? "on" : ""}`} onClick={() => patch({ kind: k, metric: metricsForKind(k).includes(c.metric!) ? c.metric : null })}>{CLIP_KIND_LABEL[k]}</button>)}</div>
        {metricsForKind(c.kind).length > 0 && (<>
          <div className="field-label" style={{ marginTop: 10 }}>Measured (Pocket Radar / stopwatch)</div>
          <div className="chips">{metricsForKind(c.kind).map((k) => <button key={k} className={`chip ${c.metric === k ? "on" : ""}`} onClick={() => patch({ metric: c.metric === k ? null : k })}>{METRIC_BY_KEY.get(k)!.short}</button>)}</div>
          {m && <div style={{ marginTop: 8 }}><NumberInput aria-label="Reading" value={c.value} decimals={m.decimals} placeholder={`Reading (${m.unit})`} onChange={(v) => patch({ value: v })} /></div>}
        </>)}
        <input className="note-input" style={{ marginTop: 10 }} placeholder="Note" defaultValue={c.note} onBlur={(e) => e.target.value !== c.note && patch({ note: e.target.value })} />
      </>)}

      <section className="clip-review">
        <div className="row between"><b>Coach's look</b>
          <button className="link small" onClick={review} disabled={!!busy}>{busy === "review" ? <><span className="spinner" />Looking…</> : c.review ? "Look again" : "Describe this clip"}</button></div>
        {c.review ? (<>
          <ul>{c.review.observations.map((o, i) => <li key={i}>{o}</li>)}</ul>
          <p className="small"><b>Ask her coach:</b> {c.review.checkWith}</p>
        </>) : <p className="small muted" style={{ margin: "4px 0 0" }}>The coach looks at frames {c.mark != null ? "around your mark" : "across the clip (mark contact first for a closer look)"} and describes what it sees. Observations only — swing and throwing changes stay with her coaches.</p>}
      </section>

      <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: "nowrap" }}>
        {file
          ? <button className="primary" style={{ flex: 1 }} onClick={() => shareFile(file, clipTitle(c)).catch((e) => setErr((e as Error).message))}>Share / save to album</button>
          : <button style={{ flex: 1 }} onClick={prepare} disabled={!!busy}>{busy === "file" ? <><span className="spinner" />Getting clip…</> : "Share or save…"}</button>}
      </div>
      {err && <p className="error">{err}</p>}
      {canEdit && <button className="link danger-text" style={{ marginTop: 12 }} onClick={remove}>Delete from app</button>}
    </Sheet>
  );
}

export default function ClipsPage({ athleteId, canEdit }: { athleteId?: string; canEdit: boolean }) {
  const { data, load, q } = useClips(athleteId);
  const [kind, setKind] = useState<ClipKind | "all" | "starred">("all");
  const [open, setOpen] = useState<Clip | null>(null);
  const [pick, setPick] = useState<string[] | null>(null);
  if (!data) return <main><p className="muted"><span className="spinner" />Loading…</p></main>;
  const list = data.clips.filter((c) => kind === "all" || (kind === "starred" ? c.starred || c.highlight : c.kind === kind));
  const days = [...new Set(list.map((c) => c.date))];
  const select = (c: Clip) => {
    if (!pick) return setOpen(c);
    const next = pick.includes(c.id) ? pick.filter((x) => x !== c.id) : [...pick, c.id].slice(-2);
    setPick(next);
  };
  return (
    <main>
      <BackButton fallback="/numbers" />
      <div className="row between" style={{ alignItems: "flex-end" }}>
        <div><span className="eyebrow">{data.athlete.name}</span><h1 style={{ margin: 0 }}>Videos</h1></div>
        {data.clips.length > 1 && <button className="link" onClick={() => setPick(pick ? null : [])}>{pick ? "Cancel" : "Compare"}</button>}
      </div>
      {data.storage && <p className="error">{data.storage}</p>}
      {pick ? (
        <div className="compare-bar">
          <span className="small">{pick.length < 2 ? `Pick ${2 - pick.length} clip${pick.length ? "" : "s"} to compare` : "Ready"}</span>
          <Link className={`chip ${pick.length === 2 ? "on" : ""}`} aria-disabled={pick.length < 2} href={pick.length === 2 ? `/clips/compare?a=${pick[0]}&b=${pick[1]}${q.replace("?", "&")}` : "#"}>Side by side</Link>
        </div>
      ) : (
        <section className="card" style={{ marginTop: 12 }}>
          <RecordButton athleteId={athleteId} link={{}} label="Record a clip" onAdded={() => load()} />
          <Link href={`/clips/reel${q}`} className="button wide primary" style={{ marginTop: 10 }}>Make a highlight video</Link>
          <p className="small muted" style={{ margin: "8px 0 0" }}>Record from a drill in a workout or practice to tag it automatically. Every clip goes in your shared album; the app keeps them {KEEP_DAYS} days, starred ones for good.</p>
        </section>
      )}
      <div className="chips" style={{ margin: "12px 0" }}>
        {(["all", "starred", ...ALL_CLIP_KINDS] as const).map((k) => <button key={k} className={`chip ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>{k === "all" ? "All" : k === "starred" ? "★ Kept" : CLIP_KIND_LABEL[k]}</button>)}
      </div>
      {!list.length && <p className="muted">No clips yet.</p>}
      {days.map((d) => (
        <section key={d} style={{ marginBottom: 14 }}>
          <div className="eyebrow" style={{ marginBottom: 6 }}>{dateLabel(d)}</div>
          <div className="clip-grid">{list.filter((c) => c.date === d).map((c) => <ClipThumb key={c.id} c={c} selected={pick?.includes(c.id)} onClick={() => select(c)} />)}</div>
        </section>
      ))}
      {open && <ClipSheet clip={open} q={q} canEdit={canEdit} onClose={() => setOpen(null)} onChanged={() => load()} />}
    </main>
  );
}

/** Two clips side by side (or stacked for vertical video), lined up at their marks and played together. */
export function Compare({ a, b, athleteId }: { a: string; b?: string; athleteId?: string }) {
  const { data } = useClips(athleteId);
  const [ids, setIds] = useState<[string, string | null]>([a, b ?? null]);
  const [choose, setChoose] = useState(false);
  const pa = useRef<PlayerHandle>(null), pb = useRef<PlayerHandle>(null);
  const [rate, setRate] = useState(0.5);
  if (!data) return <main><p className="muted"><span className="spinner" />Loading…</p></main>;
  const ca = data.clips.find((c) => c.id === ids[0]), cb = data.clips.find((c) => c.id === ids[1]);
  const both = (fn: (p: PlayerHandle) => void) => [pa.current, pb.current].forEach((p) => p && fn(p));
  const playBoth = () => {
    both((p) => { p.toMark(); p.setRate(rate); });
    setTimeout(() => both((p) => p.video?.play().catch(() => {})), 120);
  };
  return (
    <main>
      <BackButton fallback="/clips" />
      <h1 style={{ marginTop: 4 }}>Side by side</h1>
      <div className="compare">
        {[ca, cb].map((c, i) => c ? (
          <div key={c.id + i} className="compare-cell">
            <div className="small"><b>{clipTitle(c)}</b> · {dateLabel(c.date)}{clipValue(c) ? ` · ${clipValue(c)}` : ""}</div>
            <ClipPlayer ref={i ? pb : pa} compact src={playSrc(c)} poster={posterSrc(c)} mark={c.mark} />
            {c.mark == null && <p className="small muted" style={{ margin: 0 }}>No mark — open the clip and mark contact to line these up.</p>}
          </div>
        ) : <button key={i} className="compare-cell empty" onClick={() => setChoose(true)}>+ Pick a clip</button>)}
      </div>
      <div className="player-row" style={{ marginTop: 10 }}>
        <button className="primary" onClick={playBoth}>Play both from the marks</button>
        <button onClick={() => both((p) => p.video?.pause())}>Pause</button>
        <button onClick={() => both((p) => p.step(-1))}>‹ Frame</button>
        <button onClick={() => both((p) => p.step(1))}>Frame ›</button>
      </div>
      <div className="player-row"><span className="small muted">Speed</span>
        <span className="player-rates">{[0.25, 0.5, 1].map((r) => <button key={r} className={rate === r ? "on" : ""} onClick={() => { setRate(r); both((p) => p.setRate(r)); }}>{r}×</button>)}</span>
        <button className="link small" onClick={() => setChoose(true)}>Change second clip</button>
      </div>
      {choose && (
        <Sheet title="Compare with…" onClose={() => setChoose(false)}>
          <div className="clip-grid">{data.clips.filter((c) => c.id !== ids[0]).map((c) => <ClipThumb key={c.id} c={c} onClick={() => { setIds([ids[0], c.id]); setChoose(false); }} />)}</div>
        </Sheet>
      )}
      <p className="small muted" style={{ marginTop: 10 }}>Tip: mark the same moment (contact or release) on both clips so they start together.</p>
    </main>
  );
}
