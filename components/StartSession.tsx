"use client";
import { useState } from "react";
import { api, localDate } from "@/lib/client";
import { Sheet } from "./ScheduleEditor";

const KINDS = [["hitting", "Hitting", "Cage, tee, front toss"], ["throwing", "Throwing", "Long toss, arm care"], ["fielding", "Fielding", "Fly balls, ground balls"], ["speed", "Speed", "Sprints, base running"], ["strength", "Strength", "Lifting on your own"], ["other", "Other", "Anything else"]] as const;

/** Start a session of her own (not on the plan): pick what it is, then record and take notes on its page. */
export default function StartSession({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  async function go(kind: string) {
    setBusy(kind); setErr("");
    try { const r = await api<{ href: string }>("/api/w", { body: { action: "start", kind, date: localDate() } }); window.location.href = r.href; }
    catch (e) { setErr((e as Error).message); setBusy(""); }
  }
  return (
    <Sheet title="Start a session" onClose={onClose}>
      <p className="small muted" style={{ marginTop: 0 }}>Something not on the plan? Pick what it is. Its page lets you record clips and jot what you worked on.</p>
      <div className="start-grid">
        {KINDS.map(([k, l, s]) => <button key={k} disabled={!!busy} onClick={() => go(k)}><b>{busy === k ? "Starting…" : l}</b><span>{s}</span></button>)}
      </div>
      {err && <p className="error">{err}</p>}
    </Sheet>
  );
}
