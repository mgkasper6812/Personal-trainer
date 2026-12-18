"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import type { ChatDay, ChatLine } from "@/lib/chat";
import BackButton from "./BackButton";
import { IconCheck, IconImage } from "./icons";

type Hit = { date: string; at: string; role: "me" | "coach"; text: string; reply?: string };
const KIND: Record<string, string> = { review: "Morning report", nudge: "Check-in", workout: "Workout feedback", weighin: "Weigh-in" };
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : "numeric" });
const time = (at: string) => new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function Mark({ text, q }: { text: string; q: string }) {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "gi");
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}</>;
}

/** Past coach conversations, one per day, with search. Nothing here is ever deleted. */
export default function ChatHistory({ day }: { day: string | null }) {
  const [days, setDays] = useState<ChatDay[] | null>(null);
  const [lines, setLines] = useState<ChatLine[] | null>(null);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    setErr("");
    if (day) api<{ lines: ChatLine[] }>(`/api/chat?day=${day}`).then((r) => setLines(r.lines), (e) => setErr(e.message));
    else api<{ days: ChatDay[] }>("/api/chat?days=1").then((r) => setDays(r.days), (e) => setErr(e.message));
  }, [day]);
  useEffect(() => {
    if (day) return;
    const t = q.trim();
    if (t.length < 2) { setHits(null); return; }
    const h = setTimeout(() => api<{ results: Hit[] }>(`/api/chat?q=${encodeURIComponent(t)}`).then((r) => setHits(r.results), (e) => setErr(e.message)), 300);
    return () => clearTimeout(h);
  }, [q, day]);

  if (day) return (
    <main className="chat-page">
      <BackButton fallback="/coach/history" />
      <h1 style={{ marginBottom: 4 }}>{dayLabel(day)}</h1>
      {err && <p className="error">{err}</p>}
      {!lines && !err && <p className="muted"><span className="spinner" />Loading…</p>}
      {lines?.length === 0 && <p className="muted">Nothing saved for this day.</p>}
      <div className="chat">
        {lines?.map((l, i) => (
          <div key={i} className={`bubble ${l.role} ${l.kind ? "proactive" : ""}`}>
            {l.kind && <span className="bubble-kind">{KIND[l.kind]}</span>}
            {l.photos ? <span className="bubble-photo-note"><IconImage size={14} />{l.photos} photo{l.photos > 1 ? "s" : ""}</span> : null}
            {l.text}
            {l.actions && <div className="chat-actions">{l.actions.map((a) => <span key={a} className="chat-action"><IconCheck size={14} />{a}</span>)}</div>}
            <span className="small muted" style={{ display: "block", marginTop: 4 }}>{time(l.at)}</span>
          </div>
        ))}
      </div>
    </main>
  );

  return (
    <main>
      <BackButton fallback="/coach" />
      <h1 style={{ marginBottom: 4 }}>Earlier conversations</h1>
      <p className="small muted" style={{ marginTop: 0 }}>Every chat with your coach is kept here, by day.</p>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search — e.g. knee, protein, squats" aria-label="Search past conversations" style={{ width: "100%", marginBottom: 14 }} />
      {err && <p className="error">{err}</p>}
      {hits ? (
        hits.length === 0 ? <p className="muted">No matches.</p> : hits.map((h, i) => (
          <Link key={i} href={`/coach/history?day=${h.date}`} className="card hist-day hist-hit">
            <b className="small">{dayLabel(h.date)} · {h.role === "me" ? "You" : "Coach"}</b>
            <span><Mark text={h.text} q={q} /></span>
            {h.reply && <span className="small muted">Coach: {h.reply}</span>}
          </Link>
        ))
      ) : !days ? (!err && <p className="muted"><span className="spinner" />Loading…</p>)
        : days.length === 0 ? <p className="muted">No earlier conversations yet. After a few hours away, your chat starts fresh and the old one is saved here.</p>
        : days.map((d) => (
          <Link key={d.date} href={`/coach/history?day=${d.date}`} className="card hist-day">
            <b>{dayLabel(d.date)} <span className="small muted" style={{ display: "inline", fontWeight: 400 }}>· {d.count} message{d.count === 1 ? "" : "s"}</span></b>
            <span className="small muted">{d.preview}</span>
          </Link>
        ))}
    </main>
  );
}
