"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import type { Activity, ActivityKind } from "@/lib/activity";
import { Sheet } from "./ScheduleEditor";

const FILTERS: [ActivityKind | "all", string][] = [["all", "All"], ["session", "Sessions"], ["test", "Tests & radar"], ["checkin", "Check-ins"], ["video", "Videos"]];
const ICON: Record<ActivityKind, string> = { session: "●", test: "◆", checkin: "✓", video: "▶" };
const dayHead = (d: string, today: string) => d === today ? "Today" : new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });

/** Everything she logged, newest first: open or delete any of it. */
export default function ActivityLog({ athleteId }: { athleteId?: string }) {
  const today = localDate();
  const [items, setItems] = useState<Activity[] | null>(null);
  const [from, setFrom] = useState<string | null>(null);
  const [filter, setFilter] = useState<ActivityKind | "all">("all");
  const [menu, setMenu] = useState<Activity | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const uq = athleteId ? `&user=${athleteId}` : "";
  const load = useCallback(() => api<{ items: Activity[]; from: string }>(`/api/activity?today=${today}${uq}`).then((r) => { setItems(r.items); setFrom(r.from); }, (e) => setErr(e.message)), [today, uq]);
  useEffect(() => { load(); }, [load]);
  async function older() {
    if (!from) return;
    setBusy(true);
    try { const r = await api<{ items: Activity[]; from: string }>(`/api/activity?before=${from}${uq}`); setItems((x) => [...(x ?? []), ...r.items]); setFrom(r.from); } finally { setBusy(false); }
  }
  async function del(a: Activity) {
    if (!a.del || !confirm(`${a.del.label}?`)) return;
    setBusy(true); setErr("");
    try {
      if (a.del.what === "workout") await api(`/api/workouts/${a.del.id}`, { method: "DELETE" });
      else await api(`/api/activity${uq ? `?${uq.slice(1)}` : ""}`, { body: { what: a.del.what, id: a.del.id, type: a.del.type } });
      setMenu(null); await load();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  if (!items) return err ? <p className="error">{err}</p> : <p className="muted"><span className="spinner" />Loading…</p>;
  const shown = items.filter((x) => filter === "all" || x.kind === filter);
  const days = [...new Set(shown.map((x) => x.date))];
  return (
    <section style={{ marginTop: 12 }}>
      <div className="chips" style={{ marginBottom: 10 }}>{FILTERS.map(([k, l]) => <button key={k} className={`chip ${filter === k ? "on" : ""}`} onClick={() => setFilter(k)}>{l}</button>)}</div>
      {err && <p className="error">{err}</p>}
      {!shown.length && <p className="muted">Nothing here in the last {from ? "30 days" : "while"}.</p>}
      {days.map((d) => (
        <div key={d} className="card act-day">
          <b className="small">{dayHead(d, today)}</b>
          {shown.filter((x) => x.date === d).map((x) => (
            <div key={x.id} className="act-row">
              <span className={`act-ic k-${x.kind}`}>{ICON[x.kind]}</span>
              {x.href ? <Link href={x.href} className="act-t"><b>{x.title}</b>{x.sub && <small>{x.sub}</small>}</Link> : <span className="act-t"><b>{x.title}</b>{x.sub && <small>{x.sub}</small>}</span>}
              <button className="act-more" aria-label={`Options for ${x.title}`} onClick={() => setMenu(x)}>⋯</button>
            </div>
          ))}
        </div>
      ))}
      {from && <button className="wide" disabled={busy} onClick={older}>{busy ? "Loading…" : "Show older"}</button>}
      {menu && (
        <Sheet title={menu.title} onClose={() => setMenu(null)}>
          <p className="small muted" style={{ marginTop: 0 }}>{dayHead(menu.date, today)}{menu.sub ? ` · ${menu.sub}` : ""}</p>
          {menu.href && <Link href={menu.href} className="button wide">{menu.kind === "session" || menu.kind === "test" ? "Open (view & edit)" : "Open"}</Link>}
          {menu.del ? <button className="wide danger-text" style={{ marginTop: 8 }} disabled={busy} onClick={() => del(menu)}>{busy ? "Deleting…" : menu.del.label}</button>
            : <p className="small muted">{menu.kind === "video" ? "Delete a video by opening it and tapping Delete from app." : "This one is managed on its page."}</p>}
        </Sheet>
      )}
    </section>
  );
}
