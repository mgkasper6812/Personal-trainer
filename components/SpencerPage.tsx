"use client";
import { Fragment, useCallback, useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import type { SessionPlan, SyncStatus } from "@/lib/spencer-data";
import { startPlanWorkout } from "@/lib/workout-client";
import BackButton from "./BackButton";
import { ExerciseSheet } from "./ExerciseInfo";

type Data = {
  athlete: { id: string; name: string };
  connected: boolean;
  sheetUrl?: string; scriptConnected?: boolean; title?: string; tab?: string; start?: string | null; startDate?: string | null; trainDays?: number[]; weeks?: number;
  days?: { n: number; title: string }[];
  progress?: { total: number; done: number; next: { week: number; day: number } | null; list: { week: number; day: number; title: string; done: boolean; how?: "app" | "gym" | "skip" | null }[] };
  plan?: SessionPlan | null;
  sync?: SyncStatus | null; pending?: boolean;
  changes?: { at: string; items: string[] }[];
  nextBlock?: { tab: string; title: string } | null;
  loads?: { benchMax?: number | null; squatMax?: number | null; bodyweightLb?: number | null };
  unclear?: string[]; script?: string; scriptStandalone?: string; summary?: string;
  drafts?: { id: string; name: string; about: string; draft: boolean; his: boolean }[];
};
const SECTION: Record<string, string> = { warmup: "Warm-up / mobility", plyo: "Jumps & plyos", block1: "Block 1", block2: "Block 2", block3: "Block 3" };

export default function SpencerPage({ athleteId, parent, self }: { athleteId?: string; parent: boolean; self: boolean }) {
  const q = athleteId ? `?user=${athleteId}` : "";
  const [d, setD] = useState<Data | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [info, setInfo] = useState<string | null>(null);
  const load = useCallback((plan?: string | null) => api<Data>(`/api/spencer${q}${plan ? `${q ? "&" : "?"}plan=${plan}` : ""}`).then(setD, (e) => setErr(e.message)), [q]);
  useEffect(() => { load(pick); }, [load, pick]);

  async function act(action: string, extra: Record<string, unknown> = {}, label = "…") {
    setErr(""); setBusy(label);
    try { setD(await api<Data>(`/api/spencer${q}`, { body: { action, ...extra } }).then((r) => ({ ...d!, ...r }))); if (action !== "sync") load(pick); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(""); }
  }

  if (!d) return <main>{err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>}</main>;

  return (
    <main>
      <BackButton fallback="/today" />
      <span className="eyebrow">{d.athlete.name}</span>
      <h1 style={{ margin: 0 }}>Spencer&rsquo;s plan</h1>
      {err && <p className="error">{err}</p>}

      {!d.connected && (parent ? <ImportCard onImport={(url) => act("import", { url }, "Reading the sheet…")} busy={busy} /> : <p className="muted">Dad hasn&rsquo;t connected Spencer&rsquo;s sheet yet.</p>)}

      {d.connected && d.progress && (<>
        <p className="small muted" style={{ marginTop: 4 }}>{d.title} · tab &ldquo;{d.tab}&rdquo;{d.startDate ? ` · home sessions start ${new Date(`${d.startDate}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}` : ""} · {d.progress.done}/{d.progress.total} sessions done</p>
        <section className="card">
          <div className="sp-grid">
            <span />
            {d.days!.map((x) => <b key={x.n} className="small" style={{ textAlign: "center" }}>Day {x.n}</b>)}
            {Array.from({ length: d.weeks! }, (_, wi) => (<Fragment key={`w${wi}`}>
              <b className="small">Wk {wi + 1}</b>
              {d.days!.map((x) => {
                const s = d.progress!.list.find((y) => y.week === wi + 1 && y.day === x.n);
                const isNext = d.progress!.next?.week === wi + 1 && d.progress!.next?.day === x.n;
                const k = `w${wi + 1}d${x.n}`;
                return <button key={k} className={`cell ${s?.done ? "done" : ""} ${isNext ? "next" : ""}`} onClick={() => setPick(k)} aria-label={`Week ${wi + 1} day ${x.n}${s?.done ? ", done" : isNext ? ", next" : ""}`}>{s?.how === "gym" ? "S✓" : s?.done ? "✓" : isNext ? "Next" : "·"}</button>;
              })}
            </Fragment>))}
          </div>
          <p className="small muted" style={{ margin: "10px 0 0" }}>{d.days!.map((x) => `Day ${x.n}: ${x.title}`).join(" · ")}</p>
          {d.progress.list.some((x) => x.how === "gym") && <p className="small muted" style={{ margin: "4px 0 0" }}>S✓ = done with Spencer at the gym</p>}
        </section>

        {parent && <WhereSheIs d={d} busy={busy} act={act} />}

        {d.plan && <PlanView plan={d.plan} self={self} isNext={d.progress.next?.week === d.plan.week && d.progress.next?.day === d.plan.day}
          onInfo={setInfo} onUndo={parent && d.plan.done ? () => act("undo", { day: `w${d.plan!.week}d${d.plan!.day}` }) : undefined} />}

        <section className="card">
          <h2>Spencer&rsquo;s sheet</h2>
          <p className="small" style={{ marginTop: 0 }}>{d.sync ? d.sync.msg : d.scriptConnected ? "Connected. Results go in after each workout." : "Not connected yet — results stay in the app until Dad connects it."}</p>
          {d.sync?.skipped?.length ? <details className="small muted"><summary>Cells left alone</summary>{d.sync.skipped.map((x) => <div key={x}>{x}</div>)}</details> : null}
          <div className="row" style={{ gap: 14 }}>
            {d.scriptConnected && <button className="link" disabled={!!busy} onClick={() => act("sync", {}, "Sending…")}>{busy === "Sending…" ? "Sending…" : "Send results now"}</button>}
            {d.sheetUrl && <a href={d.sheetUrl} target="_blank" rel="noreferrer">Open the sheet ↗</a>}
          </div>
          {d.nextBlock && <p className="small">Next up: <b>{d.nextBlock.title}</b> (tab &ldquo;{d.nextBlock.tab}&rdquo;) starts after Week {d.weeks}.</p>}
          {d.changes?.length ? <><h3>Spencer&rsquo;s changes</h3>{d.changes.map((c) => <div key={c.at} className="small"><b>{c.at}</b><ul style={{ margin: "4px 0" }}>{c.items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}</> : null}
        </section>

        {parent && <Setup d={d} busy={busy} act={act} />}
      </>)}
      {info && <ExerciseSheet id={info} onClose={() => setInfo(null)} />}
    </main>
  );
}

function PlanView({ plan, self, isNext, onInfo, onUndo }: { plan: SessionPlan; self: boolean; isNext: boolean; onInfo: (id: string) => void; onUndo?: () => void }) {
  const groups = Object.entries(plan.exercises.reduce<Record<string, SessionPlan["exercises"]>>((a, e) => { (a[e.section] ??= []).push(e); return a; }, {}));
  return (
    <section className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>Week {plan.week} · Day {plan.day}</h2>{plan.done && <span className="pill green">Done</span>}</div>
      <p className="small muted" style={{ margin: "2px 0 8px" }}>{plan.title}{plan.targets.length ? ` · ${plan.targets.join(" · ")}` : ""}</p>
      {groups.map(([sec, list]) => (
        <div key={sec} style={{ marginBottom: 8 }}>
          <div className="eyebrow" style={{ margin: "10px 0 2px" }}>{SECTION[sec] ?? sec}</div>
          {list.map((e) => (
            <div key={e.key} className="sp-ex">
              <button className="link" onClick={() => onInfo(e.exerciseId)}>{e.name} <span className="small" aria-hidden>ⓘ</span></button>
              <span className="small muted" style={{ textAlign: "right" }}>
                {sec === "warmup" ? e.text : e.text}{e.rir ? ` · RIR ${e.rir}` : ""}{e.load.label ? <><br /><b className="accent-text">{e.load.label}</b></> : null}
                {e.note ? <><br /><i>{e.note}</i></> : null}
              </span>
            </div>
          ))}
        </div>
      ))}
      <p className="small muted" style={{ margin: "4px 0 10px" }}>Tap any exercise for a demo and cues.</p>
      {self && !plan.done && <button className={`wide ${isNext ? "primary" : ""}`} onClick={() => startPlanWorkout(plan, localDate())}>{isNext ? `Start Day ${plan.day}` : `Do this one instead (Week ${plan.week} Day ${plan.day})`}</button>}
      {onUndo && <button className="link small" onClick={() => confirm("Mark this session not done? It'll come up again.") && onUndo()}>Mark not done</button>}
    </section>
  );
}

/** Dad: line the plan up with real life ("Day 3 with Spencer yesterday, Day 4 today"). */
function WhereSheIs({ d, busy, act }: { d: Data; busy: string; act: (a: string, x?: Record<string, unknown>, l?: string) => void }) {
  const list = d.progress!.list;
  const key = (x: { week: number; day: number }) => `w${x.week}d${x.day}`;
  const name = (x: { week: number; day: number; title: string }) => `Wk ${x.week} Day ${x.day}: ${x.title}`;
  const today = localDate();
  const yesterday = (() => { const t = new Date(`${today}T12:00:00`); t.setDate(t.getDate() - 1); return t.toLocaleDateString("en-CA"); })();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState(d.progress!.next ? key(d.progress!.next) : key(list[0]));
  const [date, setDate] = useState(today);
  const i = list.findIndex((x) => key(x) === next);
  const prev = i > 0 ? list[i - 1] : null;
  const [gym, setGym] = useState(true);
  const [gymDate, setGymDate] = useState(yesterday);
  const after = list.slice(0, Math.max(0, i)).filter((x) => !x.done && !(gym && prev && key(x) === key(prev)));
  if (!open) return <button className="link small" style={{ margin: "0 0 12px" }} onClick={() => setOpen(true)}>Plan out of step with the gym? Set where she is ›</button>;
  return (
    <section className="card">
      <h2>Where she is</h2>
      <p className="small muted" style={{ marginTop: 0 }}>If Spencer ran one of these days with her at the gym, mark it here. The home plan then carries on in order.</p>
      <label className="small">Next session<select value={next} onChange={(e) => setNext(e.target.value)}>{list.filter((x) => x.how !== "app").map((x) => <option key={key(x)} value={key(x)}>{name(x)}</option>)}</select></label>
      <label className="small">On<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      {prev && prev.how !== "app" && (
        <label className="small row" style={{ gap: 8, alignItems: "center", marginTop: 8 }}>
          <input type="checkbox" checked={gym} onChange={(e) => setGym(e.target.checked)} style={{ width: "auto" }} />
          <span>{name(prev)} was done with Spencer at the gym on</span>
          {gym && <input type="date" value={gymDate} onChange={(e) => setGymDate(e.target.value)} style={{ width: "auto" }} />}
        </label>
      )}
      {after.length > 0 && <p className="small muted">Then {after.map((x) => `Wk ${x.week} Day ${x.day}`).join(", ")}, then the rest in order. Hold a day on Train to move it.</p>}
      <div className="row" style={{ gap: 12, marginTop: 8 }}>
        <button className="primary" disabled={!!busy || !date} onClick={async () => { await act("resume", { next, date, ...(gym && prev ? { gymKey: key(prev), gymDate } : {}) }, "Saving…"); setOpen(false); }}>{busy === "Saving…" ? "Saving…" : "Save"}</button>
        <button className="link" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </section>
  );
}

function ImportCard({ onImport, busy, initial = "" }: { onImport: (url: string) => void; busy: string; initial?: string }) {
  const [url, setUrl] = useState(initial);
  return (
    <section className="card">
      <h2>1. Spencer&rsquo;s sheet</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Paste the Google Sheets link he sent.</p>
      <input className="note-input" placeholder="https://docs.google.com/spreadsheets/d/…" value={url} onChange={(e) => setUrl(e.target.value)} />
      <button className="wide primary" style={{ marginTop: 8 }} disabled={!url || !!busy} onClick={() => onImport(url)}>{busy || (initial ? "Re-read the sheet" : "Read the sheet")}</button>
    </section>
  );
}

function Setup({ d, busy, act }: { d: Data; busy: string; act: (a: string, x?: Record<string, unknown>, l?: string) => void }) {
  const [scriptUrl, setScriptUrl] = useState("");
  const [alt, setAlt] = useState(false);
  const [loads, setLoads] = useState({ benchMax: d.loads?.benchMax ?? null, squatMax: d.loads?.squatMax ?? null, bodyweightLb: d.loads?.bodyweightLb ?? null });
  const [video, setVideo] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState("");
  const copy = async (k: string, t: string) => { try { await navigator.clipboard.writeText(t); setCopied(k); setTimeout(() => setCopied(""), 1500); } catch {} };
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return (<>
    <div className="section-label">Dad&rsquo;s setup (Maicie doesn&rsquo;t see this)</div>

    <section className="card">
      <h2>2. Connect the sheet {d.scriptConnected && <span className="pill green">Connected</span>}</h2>
      <ol className="small" style={{ paddingLeft: 18 }}>
        <li>On a computer, open Spencer&rsquo;s sheet → <b>Extensions → Apps Script</b>.</li>
        <li>Delete what&rsquo;s there, paste the script below, click <b>Save</b>.</li>
        <li><b>Deploy → New deployment</b> → gear icon → <b>Web app</b>. Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Click <b>Deploy</b> and allow access (Advanced → Go to project if Google warns).</li>
        <li>Copy the <b>Web app URL</b> (ends in /exec) and paste it here.</li>
      </ol>
      <textarea className="code-box" readOnly value={alt ? d.scriptStandalone : d.script} onFocus={(e) => e.currentTarget.select()} />
      <button className="link small" onClick={() => copy("script", (alt ? d.scriptStandalone : d.script) ?? "")}>{copied === "script" ? "Copied ✓" : "Copy the script"}</button>
      <details className="small" style={{ margin: "8px 0" }} open={alt} onToggle={(e) => setAlt((e.target as HTMLDetailsElement).open)}>
        <summary><b>Apps Script says &ldquo;page not found&rdquo;?</b></summary>
        <ul style={{ paddingLeft: 18 }}>
          <li>Several Google accounts signed in? Open the sheet in a <b>private window</b> signed in only with the account that can edit it.</li>
          <li>On a phone? It only works in a computer browser.</li>
          <li>A green <b>.XLSX</b> tag by the title? It&rsquo;s an Excel file: <b>File → Save as Google Sheets</b>, then send us the new link.</li>
          <li>Or skip the menu: go to <b>script.google.com</b> → <b>New project</b>, paste this version of the script (it points at Spencer&rsquo;s sheet by its ID; the box above now shows it), then do steps 3–4. Google will ask to let it see and edit your spreadsheets — that&rsquo;s so it can write into his.</li>
        </ul>
      </details>
      <p className="small muted">The script has a private key, so only this app can use it. It writes only into empty result cells (or ones it filled), and puts her notes under Spencer&rsquo;s text — never over it.</p>
      <input className="note-input" placeholder="https://script.google.com/macros/s/…/exec" value={scriptUrl} onChange={(e) => setScriptUrl(e.target.value)} />
      <button className="wide primary" style={{ marginTop: 8 }} disabled={!scriptUrl || !!busy} onClick={() => act("connect", { scriptUrl }, "Connecting…")}>{busy === "Connecting…" ? "Connecting…" : d.scriptConnected ? "Update the link" : "Connect"}</button>
    </section>

    <section className="card">
      <h2>Start date</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Nothing is pencilled in before this day. It comes from &ldquo;Date Start&rdquo; on his sheet unless you change it.</p>
      <input type="date" defaultValue={d.startDate ?? ""} onChange={(e) => act("start", { date: e.target.value || null }, "Saving…")} />
    </section>

    <section className="card">
      <h2>Training days</h2>
      <p className="small muted" style={{ marginTop: 0 }}>The days Spencer wants her lifting. His sessions go only on these, in order; a missed day pushes to the next one. None picked = the app chooses around her schedule.</p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((n, i) => {
          const on = (d.trainDays ?? []).includes(i);
          return <button key={n} className={on ? "primary" : ""} aria-pressed={on} disabled={!!busy} style={{ minWidth: 48 }}
            onClick={() => act("days", { days: on ? (d.trainDays ?? []).filter((x) => x !== i) : [...(d.trainDays ?? []), i] }, "Saving…")}>{n}</button>;
        })}
      </div>
    </section>

    <section className="card">
      <h2>3. Loads</h2>
      <p className="small muted" style={{ marginTop: 0 }}>Speed bench and speed box squat are % of her max. The two loaded jumps are % of bodyweight — her weight is kept private and only used for that math; she only sees dumbbell weights.</p>
      <div className="grid2">
        <label className="small">Bench max (lb)<input inputMode="decimal" defaultValue={loads.benchMax ?? ""} onChange={(e) => setLoads({ ...loads, benchMax: num(e.target.value) })} /></label>
        <label className="small">Squat max (lb)<input inputMode="decimal" defaultValue={loads.squatMax ?? ""} onChange={(e) => setLoads({ ...loads, squatMax: num(e.target.value) })} /></label>
        <label className="small">Her bodyweight (lb, private)<input inputMode="decimal" defaultValue={loads.bodyweightLb ?? ""} onChange={(e) => setLoads({ ...loads, bodyweightLb: num(e.target.value) })} /></label>
      </div>
      <p className="small muted">No max? Leave it blank — the app estimates her squat max from her heavy back squat sets on Day 1.</p>
      <button className="wide" disabled={!!busy} onClick={() => act("loads", loads, "Saving…")}>Save loads</button>
    </section>

    <section className="card">
      <h2>4. Check with Spencer</h2>
      <p className="small muted" style={{ marginTop: 0 }}>How the app reads his sheet, with the unclear spots. Text it to him.</p>
      {d.unclear?.length ? <ul className="small">{d.unclear.map((u) => <li key={u}>{u}</li>)}</ul> : null}
      <textarea className="code-box" readOnly value={d.summary} onFocus={(e) => e.currentTarget.select()} />
      <div className="row" style={{ gap: 14 }}>
        <button className="link small" onClick={() => copy("sum", d.summary ?? "")}>{copied === "sum" ? "Copied ✓" : "Copy"}</button>
        <button className="link small" onClick={() => (navigator as Navigator).share?.({ text: d.summary }).catch(() => {})}>Share…</button>
        <button className="link small" disabled={!!busy} onClick={() => act("refresh", {}, "Reading…")}>{busy === "Reading…" ? "Reading…" : "Re-read his sheet now"}</button>
      </div>
    </section>

    {d.drafts?.length ? (
      <section className="card">
        <h2>5. Demos to confirm</h2>
        <p className="small muted" style={{ marginTop: 0 }}>These are Spencer&rsquo;s own terms; she sees our reading marked &ldquo;draft&rdquo;. Confirm it, or paste his video link.</p>
        {d.drafts.map((x) => (
          <div key={x.id} style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}>
            <b className="small">{x.name}</b> {x.his ? <span className="pill green">His video</span> : !x.draft ? <span className="pill green">Confirmed</span> : null}
            {x.about && <p className="small muted" style={{ margin: "2px 0" }}>{x.about}</p>}
            <div className="row" style={{ gap: 8, flexWrap: "nowrap" }}>
              <input className="note-input" style={{ flex: 1 }} placeholder="His YouTube link (optional)" value={video[x.id] ?? ""} onChange={(e) => setVideo({ ...video, [x.id]: e.target.value })} />
              {video[x.id] ? <button className="chip on" onClick={() => act("video", { exerciseId: x.id, url: video[x.id] })}>Use</button>
                : x.draft ? <button className="chip" onClick={() => act("confirm", { exerciseId: x.id })}>Looks right</button> : null}
            </div>
          </div>
        ))}
      </section>
    ) : null}

    <ImportCard onImport={(url) => act("import", { url }, "Reading the sheet…")} busy={busy === "Reading the sheet…" ? busy : ""} initial={d.sheetUrl} />
  </>);
}
