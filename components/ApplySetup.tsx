"use client";
import { useState } from "react";
import { api, localDate } from "@/lib/client";
import BackButton from "./BackButton";

/** Paste a setup code made in chat with Claude: preview what it changes, then apply. */
export default function ApplySetup() {
  const [code, setCode] = useState("");
  const [summary, setSummary] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState("");
  const [err, setErr] = useState("");
  async function run(apply: boolean) {
    setBusy(true); setErr("");
    try {
      const r = await api<{ summary: string[]; applied?: boolean; name?: string }>("/api/setup-code", { body: { code, apply, today: localDate() } });
      setSummary(r.summary);
      if (r.applied) setDone(r.name ?? "");
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  }
  return (
    <main>
      <BackButton fallback="/me" />
      <h1>Apply a setup</h1>
      <p className="muted">Setup happens in chat with Claude. Paste the setup code it gives you (it starts with <b>FTSETUP1.</b>), check what it changes, then apply.</p>
      {done ? (
        <section className="card">
          <h2 style={{ marginTop: 0 }}>Done — {done} is set up ✓</h2>
          <ul className="small">{summary?.map((s) => <li key={s}>{s}</li>)}</ul>
          <button className="primary wide" onClick={() => { window.location.href = "/today"; }}>Go to Today</button>
        </section>
      ) : (<>
        <textarea rows={8} className="mono" placeholder="FTSETUP1.…" value={code} onChange={(e) => { setCode(e.target.value); setSummary(null); }} spellCheck={false} autoCapitalize="off" autoCorrect="off" />
        {err && <p className="error">{err}</p>}
        {summary ? (
          <section className="card" style={{ marginTop: 12 }}>
            <span className="eyebrow">This will</span>
            <ul className="small">{summary.map((s) => <li key={s}>{s}</li>)}</ul>
            <button className="primary wide" disabled={busy} onClick={() => run(true)}>{busy ? <><span className="spinner" />Applying… (building the program can take a minute)</> : "Apply"}</button>
          </section>
        ) : <button className="primary wide" style={{ marginTop: 12 }} disabled={busy || !code.trim()} onClick={() => run(false)}>{busy ? "Checking…" : "Check code"}</button>}
      </>)}
    </main>
  );
}
