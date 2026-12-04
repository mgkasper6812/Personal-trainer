"use client";
import Link from "next/link";
import BackButton from "./BackButton";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { IconCamera, IconChart, IconChevron, IconHeart, IconUser, IconUsers, IconWatch } from "./icons";
import { SHORTCUT_NAME } from "./WorkoutDetail";
import NotificationSettings from "./NotificationSettings";
import OpenSideButton from "./OpenSideButton";

export default function Settings({ name, role, others = [] }: { name: string; role: "parent" | "athlete"; others?: { id: string; name: string }[] }) {
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState("");
  useEffect(() => {
    setOrigin(window.location.origin);
    api<{ token: string }>("/api/health/token").then((r) => setToken(r.token), () => {});
  }, []);
  const copy = async (label: string, text: string) => { try { await navigator.clipboard.writeText(text); setCopied(label); setTimeout(() => setCopied(""), 1500); } catch {} };
  const url = `${origin}/api/health`;

  return (
    <main>
      <BackButton fallback="/today" />
      <div className="row" style={{ gap: 14, margin: "10px 0 18px" }}>
        <span className="avatar big-avatar">{name.slice(0, 1).toUpperCase()}</span>
        <div><h1 style={{ margin: 0 }}>{name}</h1><span className="small muted">{role === "parent" ? "Parent" : "Athlete"}</span></div>
      </div>
      <div className="card menu">
        {others.map((o) => <OpenSideButton key={o.id} id={o.id} name={o.name} className="menu-row"><IconUsers /><span>View {o.name}&rsquo;s app</span><IconChevron size={18} /></OpenSideButton>)}
        {role === "parent" && <Link href="/me/health" className="menu-row"><IconHeart /><span>Health bio</span><IconChevron size={18} /></Link>}
        {role === "parent" && <Link href="/family" className="menu-row"><IconUsers /><span>Family &amp; alerts</span><IconChevron size={18} /></Link>}
        {role === "athlete" && <Link href="/clips" className="menu-row"><IconCamera /><span>Videos</span><IconChevron size={18} /></Link>}
        {others.map((o) => <Link key={`v${o.id}`} href={`/clips?user=${o.id}`} className="menu-row"><IconCamera /><span>{o.name}&rsquo;s videos</span><IconChevron size={18} /></Link>)}
        <Link href="/progress" className="menu-row"><IconChart /><span>Progress</span><IconChevron size={18} /></Link>
        <Link href="/history" className="menu-row"><IconChart /><span>Workout history</span><IconChevron size={18} /></Link>
        {others.map((o) => <Link key={`wk${o.id}`} href={`/week?athlete=${o.id}`} className="menu-row"><IconUsers /><span>{o.name}&rsquo;s week &amp; practice</span><IconChevron size={18} /></Link>)}
        {(role === "parent" ? others : [null]).map((o) => <Link key={o?.id ?? "me"} href={o ? `/spencer?user=${o.id}` : "/spencer"} className="menu-row"><IconChart /><span>Spencer&rsquo;s plan{o ? ` (${o.name})` : ""}</span><IconChevron size={18} /></Link>)}
        {role === "parent" && <Link href="/me/setup" className="menu-row"><IconUser /><span>Apply a setup code</span><IconChevron size={18} /></Link>}
        <a href="#watch" className="menu-row"><IconWatch /><span>Apple Watch sync</span><IconChevron size={18} /></a>
      </div>

      <NotificationSettings role={role} />

      <div className="card" id="watch">
        <h2>Apple Watch sync</h2>
        <p className="small">How it works: start a <b>Traditional Strength Training</b> (or Walk) workout on your Watch, log your sets here on your phone, and end both when you&apos;re done. On the workout summary, tap <b>Add Watch data</b> — a Shortcut reads heart rate and calories from Apple Health and sends them here.</p>
        <p className="small"><b>One-time setup (about 2 minutes) in the Shortcuts app:</b></p>
        <ol className="small steps">
          <li>Tap <b>+</b> to make a new shortcut. Name it exactly <b>{SHORTCUT_NAME}</b>.</li>
          <li>Add <b>Get Dictionary from Input</b> (input = Shortcut Input).</li>
          <li>Add <b>Get Dictionary Value</b> → key <code>start</code>, then <b>Get Dates from Input</b>. Repeat for key <code>end</code>.</li>
          <li>Add <b>Find Health Samples</b>: Type <b>Heart Rate</b>, Start Date <b>is after</b> the start date, and <b>is before</b> the end date.</li>
          <li>Add <b>Calculate Statistics</b> → <b>Average</b> of those samples. Add another → <b>Maximum</b>.</li>
          <li>Add <b>Find Health Samples</b>: Type <b>Active Energy</b>, same dates, then <b>Calculate Statistics → Sum</b>.</li>
          <li>Add <b>Get Contents of URL</b>: URL below, Method <b>POST</b>, Request Body <b>JSON</b> with fields:
            <code>token</code> (your token below), <code>kind</code> = <code>workout</code>, <code>workoutId</code> (Dictionary Value for key <code>id</code>),
            <code>avgHR</code>, <code>maxHR</code>, <code>calories</code> (the three statistics).</li>
          <li>Run it once from a workout summary and tap <b>Allow</b> for Health access.</li>
        </ol>
        <label>URL<div className="row" style={{ flexWrap: "nowrap" }}><input readOnly value={url} /><button onClick={() => copy("url", url)}>{copied === "url" ? "✓" : "Copy"}</button></div></label>
        <label style={{ marginTop: 10 }}>Your token (keep private)<div className="row" style={{ flexWrap: "nowrap" }}><input readOnly value={token} /><button onClick={() => copy("token", token)}>{copied === "token" ? "✓" : "Copy"}</button></div></label>
        <p className="small muted">Smart scale: make a second shortcut (or a daily Personal Automation) with <b>Find Health Samples</b> → Type <b>Weight</b>, Limit 1, sorted latest first, then POST JSON <code>{"{token, kind: \"weight\", lb}"}</code> to the same URL.</p>
        <button className="link small" onClick={async () => { if (confirm("Make a new token? Your Shortcut will need the new one.")) setToken((await api<{ token: string }>("/api/health/token", { body: {} })).token); }}>Reset token</button>
      </div>

      <div className="card">
        <h2>About</h2>
        <p className="small muted">General fitness guidance, not medical advice. {role === "parent" ? "Your doctor leads on A1C targets and medications." : "Pain means stop and tell your dad."}</p>
      </div>
      <button className="wide" onClick={async () => { await api("/api/logout", { body: {} }); window.location.href = "/login"; }}>Sign out</button>
    </main>
  );
}
