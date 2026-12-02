"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";

export type PlayerHandle = { video: HTMLVideoElement | null; toMark: () => void; step: (frames: number) => void; setRate: (r: number) => void };
type Pt = { x: number; y: number };
type Shape = { type: "line" | "angle"; pts: Pt[] };

const FRAME = 1 / 30;
const RATES = [0.25, 0.5, 1];
const fmt = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, "0")}`;

function angleAt(a: Pt, b: Pt, c: Pt) {
  const v1 = { x: a.x - b.x, y: a.y - b.y }, v2 = { x: c.x - b.x, y: c.y - b.y };
  const d = Math.acos(Math.max(-1, Math.min(1, (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y) || 1))));
  return Math.round((d * 180) / Math.PI);
}

/** Video player built for reviewing reps: slow speeds, frame steps, loop, a mark at contact/release, and lines/angles drawn on the frame. */
const ClipPlayer = forwardRef<PlayerHandle, {
  src: string; poster?: string; mark?: number | null; onMark?: (t: number | null) => void; compact?: boolean; onTime?: (t: number) => void;
}>(function ClipPlayer({ src, poster, mark = null, onMark, compact = false, onTime }, ref) {
  const v = useRef<HTMLVideoElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [rate, setRateS] = useState(compact ? 1 : 0.5);
  const [loop, setLoop] = useState(true);
  const [tool, setTool] = useState<"none" | "line" | "angle">("none");
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [draft, setDraft] = useState<Pt[]>([]);

  const setRate = (r: number) => { setRateS(r); if (v.current) v.current.playbackRate = r; };
  const step = (n: number) => { const el = v.current; if (!el) return; el.pause(); el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + n * FRAME)); };
  const toMark = () => { const el = v.current; if (el && mark != null) { el.pause(); el.currentTime = mark; } };
  useImperativeHandle(ref, () => ({ video: v.current, toMark, step, setRate }));

  useEffect(() => { if (v.current) v.current.playbackRate = rate; }, [rate, src]);
  useEffect(() => { if (mark != null && v.current && v.current.readyState >= 1) v.current.currentTime = mark; }, [src]); // eslint-disable-line react-hooks/exhaustive-deps

  // draw overlay
  useEffect(() => {
    const c = cv.current; if (!c) return;
    const r = c.getBoundingClientRect(); c.width = r.width * 2; c.height = r.height * 2;
    const g = c.getContext("2d")!; g.clearRect(0, 0, c.width, c.height); g.lineWidth = 5; g.lineCap = "round";
    const P = (p: Pt) => [p.x * c.width, p.y * c.height] as const;
    const all = [...shapes, ...(draft.length ? [{ type: tool === "angle" ? "angle" : "line", pts: draft } as Shape] : [])];
    for (const s of all) {
      g.strokeStyle = "#FFD60A"; g.fillStyle = "#FFD60A";
      g.beginPath(); s.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p)))); g.stroke();
      s.pts.forEach((p) => { g.beginPath(); g.arc(...P(p), 7, 0, Math.PI * 2); g.fill(); });
      if (s.type === "angle" && s.pts.length === 3) {
        const [x, y] = P(s.pts[1]); g.font = "bold 34px Inter, sans-serif"; g.lineWidth = 6; g.strokeStyle = "rgba(0,0,0,.6)";
        const txt = `${angleAt(s.pts[0], s.pts[1], s.pts[2])}°`; g.strokeText(txt, x + 14, y - 14); g.fillText(txt, x + 14, y - 14); g.lineWidth = 5;
      }
    }
  }, [shapes, draft, tool]);

  function tap(e: React.PointerEvent<HTMLCanvasElement>) {
    if (tool === "none") return;
    const r = e.currentTarget.getBoundingClientRect();
    const p = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
    const pts = [...draft, p];
    if (pts.length === (tool === "line" ? 2 : 3)) { setShapes((s) => [...s, { type: tool, pts }]); setDraft([]); } else setDraft(pts);
  }
  const toggle = () => { const el = v.current; if (!el) return; el.paused ? el.play().catch(() => {}) : el.pause(); };

  return (
    <div className={`player ${compact ? "compact" : ""}`}>
      <div className="player-stage">
        <video ref={v} src={src} poster={poster} playsInline muted preload="metadata" loop={loop}
          onClick={tool === "none" ? toggle : undefined}
          onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); e.currentTarget.playbackRate = rate; if (mark != null) e.currentTarget.currentTime = mark; }}
          onTimeUpdate={(e) => { setT(e.currentTarget.currentTime); onTime?.(e.currentTarget.currentTime); }}
          onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
        <canvas ref={cv} className={`player-draw ${tool !== "none" ? "on" : ""}`} onPointerDown={tap} />
      </div>
      <input className="player-scrub" type="range" min={0} max={dur || 0} step={0.001} value={t} aria-label="Scrub"
        onChange={(e) => { if (v.current) { v.current.pause(); v.current.currentTime = Number(e.target.value); } }} />
      {mark != null && dur > 0 && <div className="player-markline"><i style={{ left: `${(mark / dur) * 100}%` }} /></div>}
      <div className="player-row">
        <button onClick={() => step(-1)} aria-label="Back one frame">‹</button>
        <button className="player-play" onClick={toggle}>{playing ? "Pause" : "Play"}</button>
        <button onClick={() => step(1)} aria-label="Forward one frame">›</button>
        <span className="small muted mono">{fmt(t)}</span>
        <span className="player-rates">{RATES.map((r) => <button key={r} className={rate === r ? "on" : ""} onClick={() => setRate(r)}>{r === 1 ? "1×" : `${r}×`}</button>)}</span>
      </div>
      {!compact && <div className="player-row">
        <button className={loop ? "on" : ""} onClick={() => setLoop(!loop)}>Loop</button>
        <button className={tool === "line" ? "on" : ""} onClick={() => { setTool(tool === "line" ? "none" : "line"); setDraft([]); }}>Line</button>
        <button className={tool === "angle" ? "on" : ""} onClick={() => { setTool(tool === "angle" ? "none" : "angle"); setDraft([]); }}>Angle</button>
        {shapes.length > 0 && <button onClick={() => { setShapes([]); setDraft([]); }}>Clear</button>}
        {onMark && <button className={mark != null ? "on" : ""} onClick={() => onMark(mark != null && Math.abs(mark - t) < 0.02 ? null : Math.round(t * 1000) / 1000)}>
          {mark != null && Math.abs(mark - t) < 0.02 ? "Unmark" : "Mark contact"}</button>}
        {mark != null && <button onClick={toMark}>Go to mark</button>}
      </div>}
      {tool !== "none" && <p className="small muted" style={{ margin: "4px 0 0" }}>{tool === "line" ? "Tap two points to draw a line." : "Tap three points — the middle one is the angle's corner."}</p>}
    </div>
  );
});
export default ClipPlayer;
