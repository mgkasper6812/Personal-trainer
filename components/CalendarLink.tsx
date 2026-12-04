"use client";
import { useState } from "react";
import { api } from "@/lib/client";

/** Subscribe her iPhone (or Dad's) to the training calendar. iOS asks "Subscribe?" and keeps it updated. */
export default function CalendarLink({ athleteId, dad }: { athleteId: string; dad: boolean }) {
  const [links, setLinks] = useState<{ webcal: string; https: string } | null>(null);
  const [msg, setMsg] = useState("");
  const get = async (): Promise<{ webcal: string; https: string }> => { if (links) return links; const r = await api<{ webcal: string; https: string }>(`/api/calendar?user=${athleteId}`); setLinks(r); return r; };
  return (
    <section className="card">
      <h2 style={{ marginTop: 0 }}>{dad ? "Her calendar" : "On my iPhone calendar"}</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Gym with Spencer, home sessions, practices with {dad ? "you" : "Dad"}, lessons and events — read-only, and it updates by itself. School stays off it.</p>
      <button className="primary wide" onClick={async () => { const l = await get(); window.location.href = l.webcal; }}>Add to iPhone Calendar</button>
      <button className="link small" style={{ marginTop: 8 }} onClick={async () => { const l = await get(); try { await navigator.clipboard.writeText(l.https); setMsg("Link copied — in Calendar: Add Calendar → Add Subscription Calendar."); } catch { setMsg(l.https); } }}>Copy the link instead</button>
      {msg && <p className="small muted" style={{ wordBreak: "break-all" }}>{msg}</p>}
      <p className="small muted">Tap <b>Subscribe</b> when the iPhone asks. To get updates sooner: Settings → Calendar → Accounts → Fetch New Data.</p>
    </section>
  );
}
