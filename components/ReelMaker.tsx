"use client";
import { useEffect, useRef, useState } from "react";
import { api, localDate } from "@/lib/client";
import { framesAt, posterAndDuration, shareFile, uploadVideo } from "@/lib/clip-client";
import { clipTitle, playSrc, posterSrc, type Clip } from "@/lib/clips";
import BackButton from "./BackButton";
import { ClipThumb, useClips } from "./Clips";

type Seg = { clipId: string; start: number; end: number; slowMo: boolean; label: string };
type Athlete = {
  name: string; position: string; gradYear: number | null; bats: string | null; throws: string | null;
  recruiting: { heightIn?: number | null; gpa?: number | null; hsTeam?: string; hsNumber?: string; travelTeam?: string; travelNumber?: string } | null;
};
type Text = { name: string; opening: boolean; teams: boolean; heightGpa: boolean; labels: boolean; corner: boolean; closing: boolean; closingText: string };

const W = 1080, H = 1920, FPS = 30;
const OPEN_SEC = 2.2, CLOSE_SEC = 3;
const MAX_CLIPS = 10;
const TEXT_KEY = "ft-reel-text";
const CUT_KEY = "ft-reel-cut"; // the cut in progress, so closing the app doesn't lose the trims
type SavedCut = { pick: string[]; segs: Seg[]; caption: string; at: number };
const ago = (ms: number) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} hr ago` : `${Math.round(m / 1440)} days ago`; };

const fmtT = (t: number) => `${t.toFixed(1)}s`;
const heightTxt = (i?: number | null) => (i ? `${Math.floor(i / 12)}'${i % 12}"` : "");
function teamsLine(a: Athlete) {
  const r = a.recruiting ?? {};
  return [r.hsTeam && `${r.hsTeam}${r.hsNumber ? ` #${r.hsNumber}` : ""}`, r.travelTeam && `${r.travelTeam}${r.travelNumber ? ` #${r.travelNumber}` : ""}`].filter(Boolean).join("  ·  ");
}
const classLine = (a: Athlete) => [a.gradYear && `Class of ${a.gradYear}`, a.position, a.bats && a.throws && `B ${a.bats} / T ${a.throws}`].filter(Boolean).join("  ·  ");
const cornerTag = (a: Athlete, name: string) => [name.toUpperCase(), a.gradYear, a.position].filter(Boolean).join(" · ");

/**
 * Highlight video maker: pick clips (or add from Photos), the coach drafts the cut,
 * you adjust it, and the phone renders a vertical video for X and emails.
 */
export default function ReelMaker({ athleteId, preselect = [] }: { athleteId?: string; preselect?: string[] }) {
  const { data, load, q } = useClips(athleteId);
  const [athlete, setAthlete] = useState<Athlete | null>(null);
  const [pick, setPick] = useState<string[]>(preselect);
  const [step, setStep] = useState<"pick" | "edit" | "render">("pick");
  const [segs, setSegs] = useState<Seg[]>([]);
  const [caption, setCaption] = useState("");
  const [text, setText] = useState<Text | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const [full, setFull] = useState<number | null>(null); // which clip is open full screen
  const scrollBack = useRef(0);
  const cutKey = `${CUT_KEY}:${athleteId ?? "me"}`;
  const [savedCut, setSavedCut] = useState<SavedCut | null>(null);
  useEffect(() => { try { const c = JSON.parse(localStorage.getItem(cutKey) ?? "null"); if (c?.segs?.length) setSavedCut(c); } catch {} }, [cutKey]);
  // keep the cut saved on the phone while working on it
  useEffect(() => {
    if (step === "pick" || !segs.length) return;
    const cut: SavedCut = { pick, segs, caption, at: Date.now() };
    setSavedCut(cut);
    try { localStorage.setItem(cutKey, JSON.stringify(cut)); } catch {}
  }, [segs, caption, step]); // eslint-disable-line react-hooks/exhaustive-deps
  const lib = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api<{ athlete: Athlete }>(`/api/numbers${q}`).then((r) => {
      setAthlete(r.athlete);
      let saved: Partial<Text> = {};
      try { saved = JSON.parse(localStorage.getItem(TEXT_KEY) ?? "{}"); } catch {}
      const a = r.athlete;
      setText({
        name: a.name, opening: true, teams: !!teamsLine(a), heightGpa: false, labels: true, corner: true, closing: true,
        closingText: [a.name, classLine(a), teamsLine(a)].filter(Boolean).join("\n"), ...saved,
      });
    }, () => {});
  }, [q]);
  useEffect(() => { if (text) try { localStorage.setItem(TEXT_KEY, JSON.stringify(text)); } catch {} }, [text]);

  if (!data || !athlete || !text) return <main><p className="muted"><span className="spinner" />Loading…</p></main>;
  const clips = data.clips.filter((c) => c.kind !== "reel");
  const byId = new Map(data.clips.map((c) => [c.id, c]));
  const toggle = (c: Clip) => setPick((p) => (p.includes(c.id) ? p.filter((x) => x !== c.id) : p.length >= MAX_CLIPS ? p : [...p, c.id]));

  async function addFromPhotos(files: FileList | null) {
    if (!files?.length) return;
    setErr("");
    const list = [...files].slice(0, MAX_CLIPS);
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      try {
        setAdding(`Adding ${i + 1} of ${list.length}…`);
        const [pathname, meta] = await Promise.all([uploadVideo(f, (p) => setAdding(`Adding ${i + 1} of ${list.length}… ${Math.round(p)}%`)), posterAndDuration(f)]);
        const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: { action: "add", pathname, contentType: f.type, size: f.size, ...meta, kind: "other", date: localDate() } });
        setPick((p) => (p.length >= MAX_CLIPS ? p : [...p, r.clip.id]));
      } catch (e) { setErr(`${f.name}: ${(e as Error).message}`); }
    }
    setAdding(null); load();
  }

  async function draft() {
    setErr(""); setBusy("Looking through the clips…");
    try {
      const chosen = pick.map((id) => byId.get(id)!).filter(Boolean);
      const frames: Record<string, { t: number[]; images: string[] }> = {};
      for (const c of chosen) {
        const d = c.duration ?? 4;
        const ts = c.mark != null ? [c.mark - 1, c.mark, c.mark + 0.8] : [d * 0.2, d * 0.5, d * 0.8];
        if (c.frames) continue; // stills saved at upload — no need to reload the video
        setBusy(`Looking at clip ${chosen.indexOf(c) + 1} of ${chosen.length}…`);
        try { frames[c.id] = await framesAt(c, ts); } catch { /* the coach can still go by the tags */ }
      }
      const profile = [text!.name, classLine(athlete!), teamsLine(athlete!)].filter(Boolean).join(", ");
      const r = await api<{ segments: Seg[]; caption: string }>(`/api/clips${q}`, { body: { action: "reelDraft", ids: chosen.map((c) => c.id), frames, profile } });
      setSegs(r.segments); setCaption(r.caption); setStep("edit");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  const total = segs.reduce((n, s) => n + (s.end - s.start) * (s.slowMo ? 2 : 1), 0) + (text.opening ? OPEN_SEC : 0) + (text.closing ? CLOSE_SEC : 0);

  if (step === "render") return <Render segs={segs} byId={byId} athlete={athlete} text={text} caption={caption} q={q} total={total} onBack={() => setStep("edit")} onSaved={load} />;

  // one clip full screen: shown on its own (no other videos on the page — iPhone Safari can go black with several)
  const fs = full != null ? segs[full] : undefined;
  const fc = fs && byId.get(fs.clipId);
  if (step === "edit" && full != null && fs && fc) return (
    <TrimView key={full} s={fs} c={fc} n={full + 1} count={segs.length}
      set={(p) => setSegs((x) => x.map((y, j) => (j === full ? { ...y, ...p } : y)))}
      go={(d) => setFull((f) => (f == null ? f : Math.min(segs.length - 1, Math.max(0, f + d))))}
      close={() => { setFull(null); requestAnimationFrame(() => window.scrollTo(0, scrollBack.current)); }} />
  );

  if (step === "edit") return (
    <main>
      <button className="link" onClick={() => setStep("pick")}>‹ Clips</button>
      <h1 style={{ margin: "6px 0 2px" }}>Your cut</h1>
      <p className="small muted" style={{ marginTop: 0 }}>About {Math.round(total)} seconds, vertical. Reorder, trim, or change the words, then make the video.</p>
      {segs.map((s, i) => {
        const c = byId.get(s.clipId);
        if (!c) return null;
        const set = (p: Partial<Seg>) => setSegs((x) => x.map((y, j) => (j === i ? { ...y, ...p } : y)));
        const move = (d: -1 | 1) => setSegs((x) => { const n = [...x]; const j = i + d; if (j < 0 || j >= n.length) return x; [n[i], n[j]] = [n[j], n[i]]; return n; });
        return <SegCard key={`${s.clipId}-${i}`} s={s} c={c} n={i + 1} last={i === segs.length - 1} set={set} move={move} remove={() => setSegs((x) => x.filter((_, j) => j !== i))} open={() => { scrollBack.current = window.scrollY; setFull(i); }} />;
      })}

      <section className="card">
        <h2>Words on the video</h2>
        <label className="field-label" htmlFor="reel-name">Name on the video</label>
        <input id="reel-name" className="note-input" value={text.name} onChange={(e) => setText({ ...text, name: e.target.value })} />
        <div className="chips" style={{ margin: "10px 0" }}>
          {([["opening", "Opening card"], ["teams", "Teams & numbers"], ["heightGpa", "Height / GPA"], ["labels", "Drill & numbers on clips"], ["corner", "Name in corner"], ["closing", "Closing card"]] as const).map(([k, l]) => (
            <button key={k} className={`chip ${text[k] ? "on" : ""}`} onClick={() => setText({ ...text, [k]: !text[k] })}>{l}</button>
          ))}
        </div>
        {text.closing && (<>
          <label className="field-label" htmlFor="reel-close">Closing card (one line each — add her email or X handle)</label>
          <textarea id="reel-close" className="note-input" rows={4} value={text.closingText} onChange={(e) => setText({ ...text, closingText: e.target.value })} />
        </>)}
      </section>

      <section className="card">
        <h2>Post text for X</h2>
        <textarea className="note-input" rows={3} value={caption} onChange={(e) => setCaption(e.target.value)} />
        <button className="link small" onClick={() => navigator.clipboard?.writeText(caption)}>Copy</button>
      </section>
      {err && <p className="error">{err}</p>}
      <button className="wide primary" disabled={!segs.length} onClick={() => setStep("render")}>Make the video</button>
    </main>
  );

  return (
    <main>
      <BackButton fallback={`/clips${q}`} />
      <span className="eyebrow">{data.athlete.name}</span>
      <h1 style={{ margin: 0 }}>Make a highlight video</h1>
      <p className="small muted">Pick up to {MAX_CLIPS} clips in the order you like. The coach picks the best seconds of each and writes the labels; you can change everything before it&rsquo;s made.</p>
      <div className="row" style={{ gap: 8, margin: "10px 0" }}>
        <button className="wide" disabled={!!adding} onClick={() => lib.current?.click()}>{adding ?? "+ Add videos from Photos"}</button>
      </div>
      {savedCut && (() => {
        const live = savedCut.segs.filter((x) => byId.has(x.clipId));
        if (!live.length) return null;
        return (
          <section className="card" style={{ margin: "10px 0" }}>
            <b>Your last cut</b>
            <p className="small muted" style={{ margin: "4px 0 8px" }}>{live.length} clip{live.length === 1 ? "" : "s"}, trimmed · saved {ago(savedCut.at)}</p>
            <div className="row" style={{ gap: 8 }}>
              <button className="primary" onClick={() => { setPick(savedCut.pick.filter((id) => byId.has(id))); setSegs(live); setCaption(savedCut.caption); setStep("edit"); }}>Pick up where you left off</button>
              <button className="link small" onClick={() => { try { localStorage.removeItem(cutKey); } catch {} setSavedCut(null); }}>Start over</button>
            </div>
          </section>
        );
      })()}
      <input ref={lib} type="file" accept="video/*" multiple hidden onChange={(e) => { addFromPhotos(e.target.files); e.target.value = ""; }} />
      {data.storage && <p className="error">{data.storage}</p>}
      {!clips.length && <p className="muted">No clips yet — record some in a workout or practice, or add them from Photos.</p>}
      <div className="clip-grid">
        {clips.map((c) => (
          <div key={c.id} className="reel-pick">
            <ClipThumb c={c} selected={pick.includes(c.id)} onClick={() => toggle(c)} />
            {pick.includes(c.id) && <span className="reel-num">{pick.indexOf(c.id) + 1}</span>}
          </div>
        ))}
      </div>
      {err && <p className="error">{err}</p>}
      <div className="reel-go">
        <button className="wide primary" disabled={!pick.length || !!busy || !!adding} onClick={draft}>
          {busy || (pick.length ? `Draft the video (${pick.length} clip${pick.length === 1 ? "" : "s"})` : "Pick clips")}
        </button>
      </div>
    </main>
  );
}

function SegCard({ s, c, n, last, set, move, remove, open }: { s: Seg; c: Clip; n: number; last: boolean; set: (p: Partial<Seg>) => void; move: (d: -1 | 1) => void; remove: () => void; open: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const d = c.duration ?? Math.max(s.end, 4);
  const preview = () => {
    const el = v.current; if (!el) return;
    el.currentTime = s.start; el.playbackRate = s.slowMo ? 0.5 : 1; el.play().catch(() => {});
  };
  return (
    <section className="card reel-seg">
      <div className="reel-seg-top">
        <video ref={v} src={playSrc(c)} poster={posterSrc(c)} muted playsInline preload="metadata" onClick={open}
          onTimeUpdate={(e) => { if (e.currentTarget.currentTime >= s.end) { e.currentTarget.pause(); e.currentTarget.currentTime = s.start; } }}
          onLoadedMetadata={(e) => { e.currentTarget.currentTime = s.start; }} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row between"><b>{n}. {clipTitle(c)}</b><span className="small muted">{fmtT(s.end - s.start)}{s.slowMo ? " · slow" : ""}</span></div>
          <input className="note-input" aria-label="Label on the video" value={s.label} onChange={(e) => set({ label: e.target.value })} />
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <button className="chip on" onClick={open}>⤢ Full screen</button>
            <button className="chip" onClick={preview}>▶ Preview</button>
            <button className={`chip ${s.slowMo ? "on" : ""}`} onClick={() => set({ slowMo: !s.slowMo })}>Slow-mo</button>
          </div>
        </div>
      </div>
      <label className="reel-range"><span>Start {fmtT(s.start)}</span>
        <input type="range" min={0} max={d} step={0.05} value={s.start} onChange={(e) => { const t = Number(e.target.value); set({ start: Math.min(t, s.end - 0.5) }); if (v.current) v.current.currentTime = t; }} /></label>
      <label className="reel-range"><span>End {fmtT(s.end)}</span>
        <input type="range" min={0} max={d} step={0.05} value={s.end} onChange={(e) => { const t = Number(e.target.value); set({ end: Math.max(t, s.start + 0.5) }); if (v.current) v.current.currentTime = t; }} /></label>
      <div className="row" style={{ gap: 14 }}>
        <button className="link small" disabled={n === 1} onClick={() => move(-1)}>↑ Up</button>
        <button className="link small" disabled={last} onClick={() => move(1)}>↓ Down</button>
        <button className="link small danger-text" onClick={remove}>Remove</button>
      </div>
    </section>
  );
}

/**
 * One clip full screen: watch it big, drag the start and end handles on the timeline
 * (the video shows the exact frame while you drag), nudge by a tenth of a second, or
 * pause where you want and tap "Start here" / "End here". The trimmed part loops.
 */
function TrimView({ s, c, n, count, set, go, close }: { s: Seg; c: Clip; n: number; count: number; set: (p: Partial<Seg>) => void; go: (d: -1 | 1) => void; close: () => void }) {
  const v = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const drag = useRef<"start" | "end" | "head" | null>(null);
  const seg = useRef(s); seg.current = s;
  const [dur, setDur] = useState(c.duration ?? Math.max(s.end, 4));
  const [now, setNow] = useState(s.start);
  const [playing, setPlaying] = useState(false);
  const MIN = 0.3;

  // lock the page behind while open; Escape closes, arrows move between clips
  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); else if (e.key === "ArrowLeft") go(-1); else if (e.key === "ArrowRight") go(1); else if (e.key === " ") { e.preventDefault(); toggle(); } };
    window.addEventListener("keydown", key);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", key); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const seek = (t: number) => { const el = v.current; if (!el) return; el.currentTime = t; setNow(t); };
  const play = () => {
    const el = v.current; if (!el) return;
    const { start, end, slowMo } = seg.current;
    if (el.currentTime < start || el.currentTime >= end - 0.05) el.currentTime = start;
    el.playbackRate = slowMo ? 0.5 : 1; el.play().catch(() => {});
  };
  const pause = () => v.current?.pause();
  const toggle = () => (v.current && !v.current.paused ? pause() : play());

  const setStart = (t: number) => { const x = Math.max(0, Math.min(t, seg.current.end - MIN)); set({ start: x }); seek(x); };
  const setEnd = (t: number) => { const x = Math.min(dur, Math.max(t, seg.current.start + MIN)); set({ end: x }); seek(x); };

  const timeAt = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(dur, ((clientX - r.left) / r.width) * dur));
  };
  const onDown = (e: React.PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    const px = (t: number) => r.left + (t / dur) * r.width;
    const ds = Math.abs(e.clientX - px(s.start)), de = Math.abs(e.clientX - px(s.end));
    drag.current = Math.min(ds, de) < 28 ? (ds <= de ? "start" : "end") : "head";
    pause();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onMove(e);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const t = timeAt(e.clientX);
    if (drag.current === "start") setStart(t); else if (drag.current === "end") setEnd(t); else seek(t);
  };
  const onUp = () => { drag.current = null; };

  const pct = (t: number) => `${(t / dur) * 100}%`;
  return (
    <div className="trim-full" role="dialog" aria-label={`Trim clip ${n}`}>
      <div className="trim-top">
        <button className="link" disabled={n === 1} onClick={() => go(-1)}>‹ Prev</button>
        <div className="trim-title"><b>Clip {n} of {count}</b><span className="small muted">{clipTitle(c)}</span></div>
        <button className="link" disabled={n === count} onClick={() => go(1)}>Next ›</button>
      </div>
      <div className="trim-stage" onClick={toggle}>
        <video ref={v} src={playSrc(c)} poster={posterSrc(c)} muted playsInline preload="metadata"
          onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDur(d); e.currentTarget.currentTime = s.start; }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)}
          onTimeUpdate={(e) => {
            const el = e.currentTarget; setNow(el.currentTime);
            if (!el.paused && el.currentTime >= seg.current.end) el.currentTime = seg.current.start; // loop the trimmed part
          }} />
        {!playing && <span className="trim-play" aria-hidden>▶</span>}
      </div>
      <div className="trim-controls">
        <div className="row between small"><span>Start <b>{fmtT(s.start)}</b></span><span className="muted">{fmtT(now)}</span><span>End <b>{fmtT(s.end)}</b></span></div>
        <div ref={bar} className="trim-bar" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          <div className="trim-dim" style={{ left: 0, width: pct(s.start) }} />
          <div className="trim-sel" style={{ left: pct(s.start), width: pct(s.end - s.start) }} />
          <div className="trim-dim" style={{ left: pct(s.end), right: 0 }} />
          <div className="trim-handle" style={{ left: pct(s.start) }} aria-label="Start" />
          <div className="trim-handle" style={{ left: pct(s.end) }} aria-label="End" />
          <div className="trim-head" style={{ left: pct(now) }} />
        </div>
        <div className="trim-nudge">
          <span className="small muted">Start</span>
          <button className="chip" onClick={() => setStart(s.start - 0.1)}>−0.1s</button>
          <button className="chip" onClick={() => setStart(s.start + 0.1)}>+0.1s</button>
          <button className="chip on" onClick={() => setStart(now)}>Start here</button>
        </div>
        <div className="trim-nudge">
          <span className="small muted">End</span>
          <button className="chip" onClick={() => setEnd(s.end - 0.1)}>−0.1s</button>
          <button className="chip" onClick={() => setEnd(s.end + 0.1)}>+0.1s</button>
          <button className="chip on" onClick={() => setEnd(now)}>End here</button>
        </div>
        <div className="row" style={{ gap: 8, marginTop: 10 }}>
          <button className="wide" onClick={toggle}>{playing ? "❚❚ Pause" : `▶ Play ${fmtT(s.end - s.start)}`}</button>
          <button className={`chip ${s.slowMo ? "on" : ""}`} onClick={() => { set({ slowMo: !s.slowMo }); if (v.current) v.current.playbackRate = s.slowMo ? 1 : 0.5; }}>Slow-mo</button>
          <button className="primary" onClick={close}>Done</button>
        </div>
      </div>
    </div>
  );
}

// ---------- rendering (on the phone: canvas → MediaRecorder) ----------

const STALLED = "The clips stopped playing on this phone, so the video couldn't finish. If Low Power Mode is on, turn it off, keep this screen open (don't lock the phone), and try again.";

function pickMime() {
  const types = ["video/mp4;codecs=avc1.42E01E", "video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"];
  return types.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function fitText(g: CanvasRenderingContext2D, t: string, max: number, size: number, weight = 700, family = "'Space Grotesk', Inter, sans-serif") {
  let s = size;
  do { g.font = `${weight} ${s}px ${family}`; s -= 2; } while (g.measureText(t).width > max && s > 20);
}
function cardBg(g: CanvasRenderingContext2D) {
  const gr = g.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, "#2A1F66"); gr.addColorStop(0.55, "#5B3FCF"); gr.addColorStop(1, "#9F86F5");
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
}
function drawCard(g: CanvasRenderingContext2D, lines: { t: string; size: number; weight?: number; alpha?: number }[]) {
  cardBg(g);
  const gap = 28;
  const heights = lines.map((l) => l.size);
  let y = H / 2 - (heights.reduce((a, b) => a + b, 0) + gap * (lines.length - 1)) / 2;
  g.textAlign = "center"; g.textBaseline = "top";
  for (const l of lines) {
    fitText(g, l.t, W - 140, l.size, l.weight ?? 700, l.weight && l.weight < 700 ? "Inter, sans-serif" : undefined);
    g.fillStyle = `rgba(255,255,255,${l.alpha ?? 1})`; g.fillText(l.t, W / 2, y); y += l.size + gap;
  }
}
function drawVideo(g: CanvasRenderingContext2D, v: CanvasImageSource, vw: number, vh: number) {
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  const cover = Math.max(W / vw, H / vh);
  if (vw > vh) {
    // wide clip in a vertical frame: dimmed fill behind, whole clip on top
    g.globalAlpha = 0.35; g.drawImage(v, (W - vw * cover) / 2, (H - vh * cover) / 2, vw * cover, vh * cover); g.globalAlpha = 1;
    const fit = W / vw; g.drawImage(v, 0, (H - vh * fit) / 2, W, vh * fit);
  } else {
    g.drawImage(v, (W - vw * cover) / 2, (H - vh * cover) / 2, vw * cover, vh * cover);
  }
}
function drawOverlays(g: CanvasRenderingContext2D, label: string, corner: string) {
  if (corner) {
    g.font = "600 38px Inter, sans-serif"; g.textAlign = "left"; g.textBaseline = "middle";
    const w = g.measureText(corner).width + 56;
    g.fillStyle = "rgba(0,0,0,.45)"; roundRect(g, 48, 110, w, 76, 38); g.fill();
    g.fillStyle = "#fff"; g.fillText(corner, 76, 148);
  }
  if (label) {
    const parts = label.split(" · ");
    const big = parts.length > 1 ? parts.slice(1).join(" · ") : "";
    const small = parts[0];
    g.textAlign = "left"; g.textBaseline = "top";
    let y = H - 330;
    if (big) {
      fitText(g, big, W - 200, 76);
      const bw = g.measureText(big).width + 64;
      const gr = g.createLinearGradient(48, 0, 48 + bw, 0); gr.addColorStop(0, "#9F86F5"); gr.addColorStop(1, "#6D4AE0");
      g.fillStyle = gr; roundRect(g, 48, y + 70, bw, 110, 28); g.fill();
      g.fillStyle = "#fff"; g.fillText(big, 80, y + 88);
    } else y += 70;
    fitText(g, small, W - 140, 48, 700);
    g.shadowColor = "rgba(0,0,0,.7)"; g.shadowBlur = 16; g.fillStyle = "#fff"; g.fillText(small, 52, y); g.shadowBlur = 0;
  }
}

function Render({ segs, byId, athlete, text, caption, q, total, onBack, onSaved }: {
  segs: Seg[]; byId: Map<string, Clip>; athlete: Athlete; text: Text; caption: string; q: string; total: number; onBack: () => void; onSaved: () => void;
}) {
  const cv = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const vidsRef = useRef<HTMLVideoElement[]>([]);
  const go = useRef<(() => void) | null>(null);
  const [frameByFrame, setFrameByFrame] = useState(false);
  const [armed, setArmed] = useState(false); // clips ready, waiting for the tap that lets Safari play them
  const [status, setStatus] = useState("Getting the clips…");
  const [pct, setPct] = useState(0);
  const [out, setOut] = useState<{ file: File; url: string } | null>(null);
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState<Clip | null>(null);
  const [saving, setSaving] = useState(false);
  const started = useRef(false);
  const stopAll = useRef<(() => void)[]>([]); // runs on cancel
  const cancelled = useRef(false);
  const cancel = () => { cancelled.current = true; stopAll.current.forEach((f) => { try { f(); } catch {} }); onBack(); };

  useEffect(() => {
    if (started.current) return; started.current = true;
    const cleanup: (() => void)[] = stopAll.current;
    const alive = () => { if (cancelled.current) throw new Error("cancelled"); };
    let noSmooth = ""; // why the frame-by-frame build wasn't possible, if it wasn't
    const clipName = (id: string) => { const c = byId.get(id); if (!c) return `Clip ${segs.findIndex((x) => x.clipId === id) + 1}`;
      const day = c.date ? new Date(`${c.date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
      return `Clip ${segs.findIndex((x) => x.clipId === id) + 1} (${[clipTitle(c), c.note?.slice(0, 40), day].filter(Boolean).join(", ")})`; };
    /** Load a clip into a <video> in the preview box; if it won't open, say which clip and why. */
    async function openVideo(id: string, host: HTMLElement) {
      const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("muted", ""); v.setAttribute("playsinline", "");
      host.insertBefore(v, host.firstChild); vidsRef.current.push(v);
      cleanup.push(() => { v.pause(); v.removeAttribute("src"); v.load(); v.remove(); }); // stops its download too
      const url = `${playSrc(byId.get(id)!)}&proxy=1`;
      v.src = url;
      try {
        await new Promise<void>((res, rej) => {
          const tm = setTimeout(() => rej(new Error("timeout")), 45000);
          v.onloadedmetadata = () => { clearTimeout(tm); res(); }; v.onerror = () => { clearTimeout(tm); rej(new Error("error")); };
        });
        return v;
      } catch (e) {
        const media = v.error ? ["", "loading was stopped", "a network error", "it couldn't be decoded", "the format isn't supported"][v.error.code] ?? `error ${v.error.code}` : (e as Error).message === "timeout" ? "it took too long to load" : "an error";
        const server = await fetch(url, { headers: { Range: "bytes=0-1" } }).then((r) => `${r.status} ${r.headers.get("content-type") ?? ""}`.trim(), () => "no answer");
        throw new Error(`Couldn't open ${clipName(id)}: the phone's video player reported ${media} (server: ${server}).`);
      }
    }
    const name = text.name.trim() || athlete.name;
    const fileName = (ext: string) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-highlights-${localDate()}.${ext}`;

    /** Decode each clip's frames and encode the video with exact timestamps. False if this browser can't (then: live recording). */
    async function buildFrames(): Promise<boolean> {
      if (typeof VideoEncoder === "undefined") { noSmooth = "this browser can't create video files (needs iOS 16.4 or newer)"; return false; }
      let mb: typeof import("mediabunny");
      try { mb = await import("mediabunny"); } catch { noSmooth = "the video tools didn't load"; return false; }
      if (!(await mb.canEncodeVideo("avc", { width: W, height: H, bitrate: mb.QUALITY_HIGH }).catch(() => false))) { noSmooth = "this browser can't create an MP4 at 1080×1920"; return false; }

      // Each clip gives frames one of two ways: decoded directly (fast), or — for a clip the decoder can't read,
      // e.g. some iPhone formats — from Safari's own video player, one exact frame at a time (slower, just as smooth).
      type Frames = (ts: number[]) => AsyncGenerator<{ canvas: CanvasImageSource; w: number; h: number } | null>;
      const ids = [...new Set(segs.map((s) => s.clipId))];
      let got = 0;
      setStatus(`Getting the clips ready (0 of ${ids.length})…`);
      const host = stage.current!;
      const sources = await Promise.all(ids.map(async (id): Promise<readonly [string, Frames]> => {
        const url = `${playSrc(byId.get(id)!)}&proxy=1`;
        const done = (f: Frames) => { got++; setStatus(`Getting the clips ready (${got} of ${ids.length})…`); return [id, f] as const; };
        if (typeof VideoDecoder !== "undefined") {
          const input = new mb.Input({ source: new mb.UrlSource(url), formats: mb.ALL_FORMATS });
          try {
            const tr = await input.getPrimaryVideoTrack();
            if (tr && (await tr.canDecode())) {
              cleanup.push(() => input.dispose());
              const turned = tr.rotation % 180 !== 0;
              const w = turned ? tr.displayHeight : tr.displayWidth, h = turned ? tr.displayWidth : tr.displayHeight;
              const sink = new mb.CanvasSink(tr, { width: Math.min(w, w > h ? 1920 : 1080), poolSize: 3 });
              const first = await tr.getFirstTimestamp();
              return done(async function* (ts) {
                for await (const wc of sink.canvasesAtTimestamps(ts.map((t) => first + t))) yield wc ? { canvas: wc.canvas, w: wc.canvas.width, h: wc.canvas.height } : null;
              });
            }
          } catch { /* fall through to the video player */ }
          input.dispose();
        }
        const v = await openVideo(id, host);
        const seek = (t: number) => new Promise<void>((res, rej) => {
          if (Math.abs(v.currentTime - t) < 0.0005 && v.readyState >= 2) return res();
          const ok = () => { clearTimeout(tm); v.removeEventListener("seeked", ok); res(); };
          const tm = setTimeout(() => { v.removeEventListener("seeked", ok); rej(new Error(`${clipName(id)} stopped loading partway. Check the connection and try again.`)); }, 20000);
          v.addEventListener("seeked", ok); v.currentTime = t;
        });
        return done(async function* (ts) {
          // aim a hair past each frame's start: landing exactly on a boundary can show the previous frame
          for (const t of ts) { alive(); await seek(t + 0.002); yield { canvas: v, w: v.videoWidth || 1080, h: v.videoHeight || 1920 }; }
        });
      }));
      setFrameByFrame(true);
      alive();
      const byClip = new Map(sources);

      const c = cv.current!; c.width = W; c.height = H;
      const g = c.getContext("2d")!;
      const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target: new mb.BufferTarget() });
      const src = new mb.CanvasSource(c, { codec: "avc", bitrate: mb.QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(src, { frameRate: FPS });
      await output.start();
      cleanup.push(() => { if (output.state === "started") output.cancel().catch(() => {}); });

      const corner = text.corner ? cornerTag(athlete, name) : "";
      const r = athlete.recruiting ?? {};
      const hg = text.heightGpa ? [heightTxt(r.heightIn), r.gpa ? `${r.gpa} GPA` : ""].filter(Boolean).join("  ·  ") : "";
      const totalFrames = Math.max(1, Math.round(total * FPS));
      let n = 0;
      const put = async () => {
        alive();
        await src.add(n / FPS, 1 / FPS); n++;
        if (n % 6 === 0) { setPct(Math.min(99, (n / totalFrames) * 100)); setStatus(`Building the video… ${Math.round(n / FPS)} of ${Math.round(total)} s`); }
      };
      const still = async (sec: number) => { for (let k = Math.round(sec * FPS); k > 0; k--) await put(); };

      setStatus("Building the video…");
      if (text.opening) {
        drawCard(g, [
          { t: name, size: 120 }, { t: classLine(athlete), size: 48, weight: 600, alpha: 0.92 },
          ...(text.teams && teamsLine(athlete) ? [{ t: teamsLine(athlete), size: 40, weight: 500, alpha: 0.85 }] : []),
          ...(hg ? [{ t: hg, size: 40, weight: 500, alpha: 0.85 }] : []),
        ]);
        await still(OPEN_SEC);
      }
      for (const s of segs) {
        const frames = byClip.get(s.clipId)!;
        const rate = s.slowMo ? 0.5 : 1;
        const count = Math.max(1, Math.round(((s.end - s.start) / rate) * FPS));
        // the source moment for each output frame (slow-mo: half as far per frame)
        const ts = Array.from({ length: count }, (_, k) => s.start + (k / FPS) * rate);
        let last: { canvas: CanvasImageSource; w: number; h: number } | null = null;
        for await (const fr of frames(ts)) {
          if (fr) last = fr;
          if (last) drawVideo(g, last.canvas, last.w, last.h); else { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }
          drawOverlays(g, text.labels ? s.label : "", corner);
          await put();
        }
      }
      if (text.closing) {
        const lines = text.closingText.split("\n").map((l) => l.trim()).filter(Boolean);
        drawCard(g, lines.map((t, i) => (i === 0 ? { t, size: 96 } : { t, size: 44, weight: 600, alpha: 0.9 })));
        await still(CLOSE_SEC);
      }
      alive();
      setStatus("Finishing…");
      await output.finalize();
      const file = new File([(output.target as InstanceType<typeof mb.BufferTarget>).buffer!], fileName("mp4"), { type: "video/mp4" });
      setOut({ file, url: URL.createObjectURL(file) }); setPct(100); setStatus("Done");
      return true;
    }

    (async () => {
      try {
        await Promise.all(["700 120px 'Space Grotesk'", "600 40px Inter", "700 48px Inter"].map((f) => document.fonts.load(f).catch(() => {})));
        // Build it frame by frame where the browser can (smooth whatever the phone's speed); otherwise record it live.
        if (await buildFrames()) return;
        alive();
        const mime = pickMime();
        if (!mime) throw new Error("This browser can't make videos. Use Safari on the iPhone or Chrome on a computer.");
        // Stream each clip from our own server (same origin, so frames can be drawn) instead of downloading whole
        // files: the phone only fetches the seconds the cut uses. All clips get ready at the same time.
        const ids = [...new Set(segs.map((s) => s.clipId))];
        const vids = new Map<string, HTMLVideoElement>();
        // the clips play inside the preview box (under the drawing): iPhone Safari won't play a video it can't see
        const host = stage.current!;
        const seekTo = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => {
          if (Math.abs(v.currentTime - t) < 0.02 && v.readyState >= 2) return res();
          const done = () => { v.removeEventListener("seeked", done); clearTimeout(tm); res(); };
          v.addEventListener("seeked", done); v.currentTime = t; const tm = setTimeout(done, 15000);
        });
        // seek to the segment and wait until its seconds are buffered (or enough to start, after a while)
        const ready = async (v: HTMLVideoElement, start: number, end: number) => {
          await seekTo(v, start);
          const want = Math.min(end, Number.isFinite(v.duration) ? v.duration : end) - 0.15;
          const ok = () => { const b = v.buffered; for (let i = 0; i < b.length; i++) if (b.start(i) <= start + 0.15 && b.end(i) >= want) return true; return false; };
          const t0 = performance.now();
          while (!ok() && !(v.readyState >= 3 && performance.now() - t0 > 8000) && performance.now() - t0 < 20000 && !cancelled.current) await new Promise((r) => setTimeout(r, 200));
        };
        let got = 0;
        setStatus(`Getting the clips ready (0 of ${ids.length})…`);
        await Promise.all(ids.map(async (id) => {
          const v = await openVideo(id, host);
          vids.set(id, v);
          const first = segs.find((x) => x.clipId === id)!;
          await ready(v, first.start, first.end);
          got++; setStatus(`Getting the clips ready (${got} of ${ids.length})…`);
        }));
        alive();

        // Safari only lets a page play videos started by a tap, so wait for one (see start())
        setStatus("Clips ready.");
        await new Promise<void>((res) => { go.current = res; setArmed(true); });
        alive();
        // the tap nudged each clip, so put them back at their first start
        await Promise.all(ids.map((id) => { const f = segs.find((x) => x.clipId === id)!; return seekTo(vids.get(id)!, f.start); }));

        const c = cv.current!; c.width = W; c.height = H;
        const g = c.getContext("2d")!;
        let scene: () => void = () => {};
        let raf = 0; const loop = () => { scene(); raf = requestAnimationFrame(loop); }; loop();
        cleanup.push(() => cancelAnimationFrame(raf));

        const corner = text.corner ? cornerTag(athlete, name) : "";
        const r = athlete.recruiting ?? {};
        const hg = text.heightGpa ? [heightTxt(r.heightIn), r.gpa ? `${r.gpa} GPA` : ""].filter(Boolean).join("  ·  ") : "";

        const stream = c.captureStream(FPS);
        alive();
        const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
        cleanup.push(() => { if (rec.state !== "inactive") rec.stop(); stream.getTracks().forEach((t) => t.stop()); });
        const chunks: Blob[] = [];
        rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
        const stopped = new Promise<void>((res) => { rec.onstop = () => res(); });
        let elapsed = 0;
        const tick = (sec: number) => { elapsed += sec; setPct(Math.min(99, (elapsed / total) * 100)); };
        const hold = (sec: number) => new Promise<void>((res) => setTimeout(res, sec * 1000));

        setStatus("Making the video — keep this screen open…");
        // the opening card draws before recording starts so the first frame isn't blank
        if (text.opening) scene = () => drawCard(g, [
          { t: name, size: 120 }, { t: classLine(athlete), size: 48, weight: 600, alpha: 0.92 },
          ...(text.teams && teamsLine(athlete) ? [{ t: teamsLine(athlete), size: 40, weight: 500, alpha: 0.85 }] : []),
          ...(hg ? [{ t: hg, size: 40, weight: 500, alpha: 0.85 }] : []),
        ]);
        else { const v0 = vids.get(segs[0].clipId)!; scene = () => { drawVideo(g, v0, v0.videoWidth || 1080, v0.videoHeight || 1920); drawOverlays(g, text.labels ? segs[0].label : "", corner); }; }
        scene();
        rec.start(500);
        if (text.opening) { await hold(OPEN_SEC); tick(OPEN_SEC); }

        for (let i = 0; i < segs.length; i++) {
          alive();
          const s = segs[i]; const v = vids.get(s.clipId)!;
          if (Math.abs(v.currentTime - s.start) > 0.02) {
            // seeking mid-video: pause the recording so the wait doesn't show as a frozen frame
            try { rec.pause(); } catch {}
            await ready(v, s.start, s.end);
            try { rec.resume(); } catch {}
          }
          // if the stream has to catch up mid-clip, pause the recording rather than record a frozen frame
          const onWait = () => { try { if (rec.state === "recording") rec.pause(); } catch {} };
          const onGo = () => { try { if (rec.state === "paused") rec.resume(); } catch {} };
          v.addEventListener("waiting", onWait); v.addEventListener("playing", onGo);
          scene = () => { drawVideo(g, v, v.videoWidth || 1080, v.videoHeight || 1920); drawOverlays(g, text.labels ? s.label : "", corner); };
          v.playbackRate = s.slowMo ? 0.5 : 1;
          const playing = await Promise.race([v.play().then(() => true, () => false), hold(12).then(() => false)]);
          if (!playing && !cancelled.current) throw new Error(STALLED);
          // stop with a message (instead of waiting forever) if the clip stops moving
          let lastT = v.currentTime, lastMove = performance.now();
          await new Promise<void>((res, rej) => {
            const check = () => {
              if (v.currentTime >= s.end || v.ended || cancelled.current) return res();
              if (v.currentTime !== lastT) { lastT = v.currentTime; lastMove = performance.now(); }
              else if (performance.now() - lastMove > 20000 || (v.paused && performance.now() - lastMove > 2000)) return rej(new Error(STALLED));
              requestAnimationFrame(check);
            };
            check();
          });
          v.pause(); v.removeEventListener("waiting", onWait); v.removeEventListener("playing", onGo); onGo();
          tick((s.end - s.start) * (s.slowMo ? 2 : 1));
        }
        if (text.closing) {
          const lines = text.closingText.split("\n").map((l) => l.trim()).filter(Boolean);
          scene = () => drawCard(g, lines.map((t, i) => (i === 0 ? { t, size: 96 } : { t, size: 44, weight: 600, alpha: 0.9 })));
          await hold(CLOSE_SEC); tick(CLOSE_SEC);
        }
        alive();
        rec.stop(); await stopped;
        stream.getTracks().forEach((t) => t.stop());
        const type = mime.split(";")[0];
        const file = new File(chunks, fileName(type.includes("mp4") ? "mp4" : "webm"), { type });
        setOut({ file, url: URL.createObjectURL(file) }); setPct(100); setStatus("Done");
      } catch (e) { if (!cancelled.current) setErr((e as Error).message + (noSmooth ? ` (The smooth way wasn't available: ${noSmooth}.)` : "")); }
      finally { if (!cancelled.current) cleanup.forEach((f) => { try { f(); } catch {} }); }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the tap: start every clip once (then pause), which tells Safari this page may play them
  function start() {
    for (const v of vidsRef.current) { const p = v.play(); if (p) p.then(() => v.pause(), () => {}); else v.pause(); }
    setArmed(false); setStatus("Making the video — keep this screen open…");
    go.current?.();
  }

  async function save() {
    if (!out) return;
    setSaving(true); setErr("");
    try {
      const [pathname, meta] = await Promise.all([uploadVideo(out.file, () => {}), posterAndDuration(out.file)]);
      const r = await api<{ clip: Clip }>(`/api/clips${q}`, { body: { action: "add", pathname, contentType: out.file.type, size: out.file.size, ...meta, kind: "reel", note: caption, date: localDate() } });
      setSaved(r.clip); onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setSaving(false); }
  }
  async function share() {
    if (!out) return;
    setErr("");
    try { await shareFile(out.file, "Highlights"); } catch (e) { setErr((e as Error).message); }
  }

  return (
    <main>
      <button className="link" onClick={out || err ? onBack : cancel}>{out || err ? "‹ Back to the cut" : "‹ Stop and go back to the cut"}</button>
      <h1 style={{ margin: "6px 0 10px" }}>{out ? "Your video" : "Making it…"}</h1>
      {!out && <>
        <div ref={stage} className="reel-stage"><canvas ref={cv} /></div>
        {armed ? (<>
          <button className="wide primary" style={{ marginTop: 12 }} onClick={start}>Start making the video</button>
          <p className="small muted">Clips ready. It takes about as long as the video ({Math.round(total)} s) — keep this screen open.</p>
        </>) : (<>
          <div className="upload-bar" style={{ marginTop: 10 }}><div style={{ width: `${Math.max(3, pct)}%` }} /></div>
          <p className="small muted">{status} {frameByFrame ? "Every frame is built one at a time, so it stays smooth — keep this screen open." : `It takes about as long as the video (${Math.round(total)} s).`}</p>
        </>)}
      </>}
      {out && <>
        <video className="reel-canvas" src={out.url} controls playsInline />
        <button className="wide primary" style={{ marginTop: 12 }} onClick={share}>Share or save to Photos</button>
        <p className="small muted" style={{ margin: "6px 0 10px" }}>Opens the share sheet: pick X to post it, Mail to email it, or Save Video for the album.</p>
        {caption && <button className="wide" onClick={() => navigator.clipboard?.writeText(caption)}>Copy the post text</button>}
        <button className="wide" style={{ marginTop: 8 }} disabled={saving || !!saved} onClick={save}>{saved ? "✓ Saved in Videos" : saving ? "Saving…" : "Keep it in the app"}</button>
        {out.file.type.includes("webm") && <p className="small muted">This browser made a .webm file. X needs .mp4 — make it on the iPhone (Safari) for posting.</p>}
      </>}
      {err && <p className="error">{err}</p>}
    </main>
  );
}
