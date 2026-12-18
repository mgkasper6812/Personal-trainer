import { listUsers, requireUser, resolveTarget } from "@/lib/auth";
import { walkedOn, getAlerts, getHabitLog, getWeights, getMealPlan, getRecipe, getCheckIn, getEvening, getProfile, getProgram, getYesterdayCheckIn, listWorkouts } from "@/lib/data";
import { addDays, daysBetween, isDate, mondayOf, weekdayName } from "@/lib/dates";
import { bad, handle, ok } from "@/lib/http";
import { getWeighIn } from "@/lib/weigh-in";
import { adjustRoutine, evaluate } from "@/lib/rules";
import { getPracticeSettings, getSchedule, getSessions } from "@/lib/practice-data";
import { blocksOn } from "@/lib/schedule";
import { getSpencer, progress as spencerProgress, sessionPlan, startOf, weekSlots } from "@/lib/spencer-data";

export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const url = new URL(req.url);
  const date = url.searchParams.get("date");
  if (!isDate(date)) return bad("Missing date");
  const target = await resolveTarget(me, url.searchParams.get("user"));
  if (!target) return bad("Not allowed", 403);
  const self = target.id === me.id;

  const [profile, rec, checkIn0, yesterday, evening, workouts, weights] = await Promise.all([
    getProfile(target.id), getProgram(target.id), getCheckIn(target.id, date), getYesterdayCheckIn(target.id, date),
    getEvening(target.id, date), listWorkouts(target.id), getWeights(target.id),
  ]);
  // Show that day's weigh-in on the check-in (older check-ins didn't keep it, and Log → Weight can change it)
  const dayWeight = weights.find((w) => w.date === date)?.lb;
  const checkIn = checkIn0 ? { ...checkIn0, weightLb: dayWeight ?? checkIn0.weightLb } : null;
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  const p = rec?.program;
  const notStarted = !!rec && date < rec.startDate;
  const slot = notStarted ? null : p?.schedule.find((s) => s.dayOfWeek === dow) ?? null;
  const base0 = slot?.routineKey ? p!.routines.find((r) => r.key === slot.routineKey) ?? null : null;
  // Spencer's block (in order, whenever she trains) replaces the old weekday trainer routines
  const sp = target.role === "athlete" ? await getSpencer(target.id) : null;
  type SP = Awaited<ReturnType<typeof sessionPlan>>;
  let spSlots: Awaited<ReturnType<typeof weekSlots>> = [];
  let spencer: { plan: SP; doneToday: boolean; offDay: { date: string; week: number; day: number; title: string } | null; nextPlan: SP; done: number; total: number; sync: string | null; pending: boolean } | null = null;
  if (sp) {
    const pr = spencerProgress(sp);
    const todayIds = workouts.filter((w) => w.date === date).map((w) => w.id);
    const doneTodayKey = Object.entries(sp.done).find(([, id]) => todayIds.includes(id))?.[0];
    // pencilled-in days (Week page): today is a Spencer day only if one is planned today
    let slots = await weekSlots(target.id, sp, mondayOf(date), date);
    // starting next week? show the first session from there
    if (!slots.some((x) => x.date >= date && !x.done)) slots = [...slots, ...(await weekSlots(target.id, sp, addDays(mondayOf(date), 7), date))];
    spSlots = slots;
    const planned = slots.find((x) => x.date === date && !x.done);
    const upcoming = slots.find((x) => !x.done && x.date > date) ?? null;
    const show = doneTodayKey ? { week: Number(doneTodayKey[1]), day: Number(doneTodayKey[3]) } : planned ?? null;
    spencer = {
      plan: show ? await sessionPlan(target.id, sp, show.week, show.day) : null, doneToday: !!doneTodayKey,
      offDay: !show ? (upcoming ? { date: upcoming.date, week: upcoming.week, day: upcoming.day, title: upcoming.title } : null) : null,
      nextPlan: !show && pr.next && (!startOf(sp) || date >= startOf(sp)!) ? await sessionPlan(target.id, sp, pr.next.week, pr.next.day) : null,
      done: pr.done, total: pr.total, sync: sp.sync?.msg ?? null, pending: sp.pending,
    };
  }
  const base = sp ? null : base0; // while Spencer's block runs, his days are her strength work
  const readiness = profile ? evaluate(profile, target.name, checkIn, yesterday, base) : null;
  const routine = base && readiness ? adjustRoutine(base, readiness) : base;
  const week = rec ? Math.floor(Math.max(0, daysBetween(rec.startDate, date)) / 7) + 1 : null;

  const monday = mondayOf(date);
  const weekStrip = Array.from({ length: 7 }, (_, i) => {
    const d = addDays(monday, i);
    const dw = new Date(`${d}T12:00:00Z`).getUTCDay();
    const s = p?.schedule.find((x) => x.dayOfWeek === dw);
    const r = s?.routineKey ? p!.routines.find((x) => x.key === s.routineKey) : null;
    const sl = spSlots.find((x) => x.date === d);
    const routine = sp ? (sl ? `Spencer Day ${sl.day}` : null) : rec && d >= rec.startDate ? r?.name ?? null : null;
    return { date: d, dow: dw, routine, done: workouts.some((w) => w.date === d) };
  });

  // This week's numbers for the rings
  const weekDates = weekStrip.map((x) => x.date);
  const weekWorkouts = workouts.filter((w) => weekDates.includes(w.date));
  const evenings = profile?.kind === "adult" ? await Promise.all(weekDates.filter((d) => d <= date).map((d) => getEvening(target.id, d))) : [];
  const weekStats = {
    done: new Set(weekWorkouts.map((w) => w.date)).size,
    planned: weekStrip.filter((x) => x.routine).length,
    activeMin: Math.round(weekWorkouts.reduce((a, w) => a + Math.max(0, (Date.parse(w.endedAt) - Date.parse(w.startedAt)) / 60000), 0)),
    eveningsOnPlan: evenings.filter((e) => e === "plan").length,
    eveningsLogged: evenings.filter(Boolean).length,
  };

  // For a parent: the other family members (with unseen alerts) for the switcher
  let family: { id: string; name: string; alerts: number }[] = [];
  if (me.role === "parent") {
    const [users, alerts] = await Promise.all([listUsers(), getAlerts()]);
    family = users.filter((u) => u.id !== me.id).map((u) => ({ id: u.id, name: u.name, alerts: alerts.filter((a) => a.athleteId === u.id && !a.seen).length }));
  }

  // Tonight's planned dinner (the user's own meal plan)
  let dinner: { id: string; title: string; timeMin: number; plateTip: string } | null = null;
  if (profile?.kind === "adult") {
    const plan = await getMealPlan(target.id, monday);
    const rid = plan.days[date];
    const rec = rid ? await getRecipe(rid) : null;
    if (rec) dinner = { id: rec.id, title: rec.title, timeMin: rec.timeMin, plateTip: rec.plateTip };
  }

  // The post-dinner walk (ticked on Tonight)
  const walked = walkedOn(await getHabitLog(target.id, date));

  // Practice with Dad (both see it) and her schedule for the day.
  const athletes = target.role === "athlete" ? [target] : self ? (await listUsers()).filter((u) => u.role === "athlete") : [];
  const practice = (await Promise.all(athletes.map(async (a) => {
    const [list, st] = await Promise.all([getSessions(a.id, monday), getPracticeSettings(a.id)]);
    return list.filter((x) => x.date === date && x.status !== "skipped").map((x) => ({ ...x, athleteId: a.id, athleteName: a.name, perWeek: st.perWeek }));
  }))).flat();
  const practiceWeek = athletes.length ? await (async () => {
    const [list, st] = await Promise.all([getSessions(athletes[0].id, monday), getPracticeSettings(athletes[0].id)]);
    return { planned: list.filter((x) => x.status !== "skipped").length, perWeek: st.perWeek, athleteId: athletes[0].id, athleteName: athletes[0].name };
  })() : null;
  const dayBlocks = target.role === "athlete" ? blocksOn(await getSchedule(target.id), date).blocks : [];

  return ok({
    practice, practiceWeek, dayBlocks, spencer,
    walked,
    dinner,
    me: { id: me.id, name: me.name, role: me.role },
    family,
    weekStats,
    user: { id: target.id, name: target.name, role: target.role, self },
    date,
    weekday: weekdayName(date),
    hasProfile: !!profile,
    hasProgram: !!rec,
    profileKind: profile?.kind ?? null,
    program: p ? { title: p.title, week, blockWeeks: p.blockWeeks, weekInfo: p.weeks.find((w) => w.week === week) ?? null } : null,
    slotNote: notStarted ? `Program starts ${weekdayName(rec!.startDate)}, ${rec!.startDate.slice(5).replace("-", "/")}` : slot?.note ?? null,
    startDate: rec?.startDate ?? null,
    routine,
    baseRoutineKey: base?.key ?? null,
    readiness,
    // Parents see the structured check-in, not her private note.
    checkIn: checkIn ? (self ? checkIn : { ...checkIn, note: undefined }) : null,
    weighIn: profile?.kind === "adult" && dayWeight != null ? await getWeighIn(target.id, date) : null,
    evening,
    tonight: profile?.kind === "adult"
      ? { tvTime: profile.tvTime, kitchenCloses: profile.kitchenCloses, swaps: profile.eveningSwaps, plan: p?.nutrition?.eveningPlan ?? null }
      : null,
    nutrition: p?.nutrition ?? null,
    fueling: p?.fueling ?? null,
    weekStrip,
    workoutsToday: workouts.filter((w) => w.date === date),
  });
});
