"use client";
import { useEffect, useState } from "react";
import { api, localDate } from "@/lib/client";
import WeighInCard from "./WeighInCard";
import type { WeighIn } from "@/lib/weigh-in";
import type { Meal } from "@/lib/data";
import { loadActive, startToday } from "@/lib/workout-client";
import FoodLogger from "./FoodLogger";
import { IconCamera, IconChat, IconCheck, IconClose, IconImage, IconPlay, IconScale, IconTrain, IconTrophy, IconCalendar } from "./icons";
import ScreenshotImport, { toDataUrl } from "./ScreenshotImport";
import { NumberInput } from "./ui";
import RadarImport from "./RadarImport";
import StartSession from "./StartSession";

type View = "menu" | "food" | "weight" | "import";
export const openLog = (view: View = "menu", meal?: Meal, date?: string) => window.dispatchEvent(new CustomEvent("open-log", { detail: { view, meal, date } }));

const addDaysLocal = (d: string, n: number) => { const x = new Date(`${d}T12:00:00`); x.setDate(x.getDate() + n); return x.toLocaleDateString("en-CA"); };
const dayName = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });

/** The one place to log anything: food, weight, check-in, workouts, screenshots. Opened by the center + button. */
export default function LogSheet({ role }: { role: "parent" | "athlete" }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>("menu");
  const [meal, setMeal] = useState<Meal | undefined>();
  const [done, setDone] = useState("");
  const [lb, setLb] = useState<number | null>(null);
  const [shot, setShot] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [day, setDay] = useState(localDate()); // the day everything in the sheet is logged to
  const adult = role === "parent";

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent<{ view: View; meal?: Meal; date?: string }>).detail ?? { view: "menu" };
      // Default to the day Home is showing (if he's looking at a past day), else today
      const viewing = window.location.pathname === "/today" ? document.documentElement.dataset.viewDate : undefined;
      const today = localDate();
      const pick = d.date ?? viewing;
      setDay(pick && pick <= today ? pick : today); setLb(null);
      setView(d.view); setMeal(d.meal); setDone(""); setCheer(null); setErr(""); setShot(null); setActive(loadActive()?.name ?? null); setOpen(true);
    };
    window.addEventListener("open-log", h);
    return () => window.removeEventListener("open-log", h);
  }, []);
  const [radar, setRadar] = useState(false);
  const [cheer, setCheer] = useState<WeighIn | null>(null);
  const [startOwn, setStartOwn] = useState(false);
  if (startOwn) return <StartSession onClose={() => setStartOwn(false)} />;
  if (radar) return <RadarImport title="Pocket Radar session" action="Save session" onClose={() => setRadar(false)}
    onDone={async (readings, kind) => { await api("/api/radar", { body: { action: "save", kind, readings, date: day } }); window.location.reload(); }} />;
  if (!open) return null;
  const close = () => setOpen(false);
  const finish = (msg: string) => { setDone(msg); setView("menu"); setTimeout(close, 1200); };
  const go = (href: string) => { close(); window.location.href = href; };

  async function saveWeight() {
    if (!lb) return;
    setErr("");
    try {
      const r = await api<{ saved: { date: string; lb: number } | null; coach: WeighIn | null }>("/api/weight", { body: { date: day, lb } });
      const saved = r.saved;
      if (!saved || saved.lb !== Math.round(lb * 10) / 10) throw new Error("It didn't save — try again.");
      window.dispatchEvent(new Event("food-logged")); window.dispatchEvent(new Event("weight-logged"));
      const when = day === localDate() ? "today" : dayName(day);
      if (r.coach) { setDone(`Weight ${saved.lb} lb saved for ${when}`); setCheer(r.coach); setView("menu"); }
      else finish(`Weight ${saved.lb} lb saved for ${when}`);
    }
    catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet log-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Log">
        <div className="row between" style={{ flexWrap: "nowrap" }}>
          {view === "menu" ? <h2 style={{ margin: 0 }}>Log</h2> : <button className="back-btn" onClick={() => setView("menu")}>‹ Log</button>}
          <button className="link" aria-label="Close" onClick={close}><IconClose /></button>
        </div>
        {!cheer && view !== "import" && <DayPicker day={day} onChange={setDay} />}
        {done && <p className="done-note"><IconCheck size={16} /> {done}</p>}
        {cheer && (<>
          <WeighInCard w={cheer} link={false} />
          <div className="row" style={{ gap: 8 }}>
            <button className="primary" style={{ flex: 1 }} onClick={close}>Done</button>
            <button style={{ flex: 1 }} onClick={() => go("/progress")}>See my trend</button>
          </div>
        </>)}

        {view === "menu" && !cheer && (
          <div className="log-grid">
            {adult && <button className="log-tile big" onClick={() => setView("food")}><IconCamera size={26} /><b>Food</b><span>Photo, label or type it</span></button>}
            <button className="log-tile" onClick={() => { close(); startToday(day); }}>{active ? <IconPlay size={24} /> : <IconTrain size={24} />}<b>{active ? "Resume workout" : "Workout"}</b><span>{active ?? (day === localDate() ? "Start today's" : `Log what you did ${dayName(day)}`)}</span></button>
            {adult && <button className="log-tile" onClick={() => setView("weight")}><IconScale size={24} /><b>Weight</b><span>Morning weigh-in</span></button>}
            {!adult && <button className="log-tile" onClick={() => { close(); setStartOwn(true); }}><IconCamera size={24} /><b>Start a session</b><span>Hitting, throwing, fielding… record it</span></button>}
            {!adult && <button className="log-tile" onClick={() => { close(); setRadar(true); }}><IconTrophy size={24} /><b>Pocket Radar</b><span>Exit velo or throw velo readings</span></button>}
            {!adult && <button className="log-tile" onClick={() => go("/clips")}><IconCamera size={24} /><b>Video</b><span>Record or add clips</span></button>}
            <button className="log-tile" onClick={() => go(`/today?checkin=1${day === localDate() ? "" : `&date=${day}`}`)}><IconCheck size={24} /><b>Check in</b><span>30 seconds</span></button>
            <button className="log-tile" onClick={() => setView("import")}><IconImage size={24} /><b>Workout screenshot</b><span>Apple Fitness, Strava</span></button>
            <button className="log-tile" onClick={() => go(`/coach?draft=${encodeURIComponent(day === localDate() ? "Log my workout: " : `Log my workout from ${dayName(day)} (${day}): `)}`)}><IconChat size={24} /><b>Tell the coach</b><span>&ldquo;Walked 30 min&rdquo; or squats 3×8 @ 185</span></button>
          </div>
        )}

        {view === "food" && <FoodLogger key={day} date={day} initialMeal={meal} onLogged={finish} />}

        {view === "weight" && (
          <div style={{ marginTop: 12 }}>
            <label>Weight (lb)<NumberInput value={lb} onChange={setLb} decimals={1} placeholder="e.g. 248.2" /></label>
            <RecentWeights />
            {err && <p className="error">{err}</p>}
            <button className="primary wide" style={{ marginTop: 12 }} onClick={saveWeight} disabled={!lb}>Save weight</button>
          </div>
        )}

        {view === "import" && (shot
          ? <ScreenshotImport image={shot} onCancel={() => setShot(null)} onDone={(s) => finish(s.split(":")[0] + " — logged")} />
          : (
            <label className="log-tile big" style={{ marginTop: 12, cursor: "pointer" }}>
              <IconImage size={26} /><b>Choose a screenshot</b><span>The finished-workout summary from Apple Fitness, Health, Strava or Garmin</span>
              <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) setShot(await toDataUrl(f)); }} />
            </label>
          ))}
      </div>
    </div>
  );
}

/** What's on file, so he can see a weigh-in stuck. */
function RecentWeights() {
  const [w, setW] = useState<{ date: string; lb: number }[] | null>(null);
  useEffect(() => { api<{ recent: { date: string; lb: number }[] }>("/api/weight").then((r) => setW(r.recent), () => setW([])); }, []);
  if (!w) return null;
  if (!w.length) return <p className="small muted">No weigh-ins on file yet.</p>;
  const d = (x: string) => new Date(`${x}T12:00:00`).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  return <p className="small muted" style={{ margin: "6px 0 0" }}>On file: {[...w].reverse().slice(0, 4).map((x) => `${x.lb} (${d(x.date)})`).join(" · ")}</p>;
}

/** Which day the sheet logs to: today, yesterday, or any earlier day (up to 90 days back). */
function DayPicker({ day, onChange }: { day: string; onChange: (d: string) => void }) {
  const today = localDate(), yest = addDaysLocal(today, -1);
  const other = day !== today && day !== yest;
  return (
    <div className="day-pick-row" role="group" aria-label="Day to log">
      <button className={`chip ${day === today ? "on" : ""}`} aria-pressed={day === today} onClick={() => onChange(today)}>Today</button>
      <button className={`chip ${day === yest ? "on" : ""}`} aria-pressed={day === yest} onClick={() => onChange(yest)}>Yesterday</button>
      <label className={`chip day-pick-other ${other ? "on" : ""}`}>
        <IconCalendar size={14} />{other ? dayName(day) : "Earlier…"}
        <input type="date" aria-label="Pick an earlier day" value={day} min={addDaysLocal(today, -90)} max={today}
          onChange={(e) => { const v = e.target.value; if (v && v <= today) onChange(v); }} />
      </label>
      {day !== today && <p className="small day-pick-note">Logging for {dayName(day)}</p>}
    </div>
  );
}
