// Spencer's (her strength trainer's) multi-week block, read straight from his Google Sheet's grid.
// Pure — safe on client and server. The sheet layout: day bands side by side ("DAY 1 (…)"), each with
// DATE, WARMUP/MOBILITY, JUMPS/PLYOS (Wk 1/2/3 columns), BLOCK 1–3 (REPS / RECORD WEIGHTS per week, NOTES),
// and a REFLECTION / NOTES BOX. Cell addresses come from the grid itself, so results land in his cells.

export type Grid = { name: string; gid: number | null; values: string[][]; merges: string[] };

export type SetPlan = { reps: string; lo: number | null; hi: number | null; each: boolean; amrap: boolean; cell: string | null };
export type WeekPlan = {
  text: string; // as written, e.g. "6-5-4-3-3-3", "4X3 @ 25% BW", "8-6ea"
  sets: SetPlan[];
  rir: string | null; // reps in reserve target, e.g. "0-1"
  pct: number | null; // % of max (speed lifts)
  bwPct: number | null; // % of bodyweight (loaded jumps)
  oneRow: boolean; // written as "3x8" on one row (one record cell for all sets)
};
export type Section = "warmup" | "plyo" | "block1" | "block2" | "block3";
export type BlockEx = {
  key: string; // stable within the block, e.g. "d1-block1-bb_back_squat"
  name: string; // Spencer's wording, tidied
  raw: string;
  section: Section;
  note: string; // his note for it ("SLOW ECCENTRIC")
  notesCell: string | null;
  weeks: WeekPlan[]; // index 0 = week 1
};
export type Scale = { kind: "RIR" | "RPE"; rows: { label: string; value: string }[] };
export type BlockDay = { n: number; title: string; dateCell: string | null; reflectionCell: string | null; targets: string[]; exercises: BlockEx[]; scale?: Scale | null };
export type SheetBlock = { tab: string; gid: number | null; title: string; start: string | null; weeks: number; days: BlockDay[]; unclear: string[]; sig: string };

// ---------- A1 helpers
export const colName = (c: number) => { let s = "", n = c + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
export const a1 = (r: number, c: number) => `${colName(c)}${r + 1}`;
function parseA1(s: string) {
  const m = s.match(/^([A-Z]+)(\d+)$/); if (!m) return null;
  let c = 0; for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}
type Rect = { r0: number; c0: number; r1: number; c1: number };
const rectOf = (s: string): Rect | null => { const [a, b] = s.split(":"); const p = parseA1(a), q = parseA1(b ?? a); return p && q ? { r0: p.r, c0: p.c, r1: q.r, c1: q.c } : null; };

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
/** Drop what the app appended under his text ("— Maicie (app): …"). */
export const APP_MARK = "— Maicie (app):";
const stripApp = (v: string) => v.split(APP_MARK)[0].trim();
const ACRO = new Set(["BB", "DB", "SA", "RFESS", "TRX", "FRC", "OH", "MB", "ER", "AEL", "RDL", "RDLS", "CARS", "PAIL", "RAIL", "TSPINE", "B-STANCE", "ROT."]);
export function tidyName(s: string) {
  return clean(s).split(" ").map((w) => {
    const u = w.toUpperCase();
    if (u === "CARS") return "CARs";
    if (u === "RDLS") return "RDLs";
    if (u === "TSPINE") return "T-Spine";
    if (u === "W/TSPINE") return "w/ T-Spine";
    if (ACRO.has(u) || /^[A-Z]+\/[A-Z]+$/.test(u) && u.length <= 9) return u;
    return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }).join(" ");
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 40);

const num = (s: string) => { const m = s.match(/\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
/** "10-8" → 8..10, "AMRAP-12" → amrap ≥12, "6ea" → 6 each, "5" → 5. */
export function parseReps(t: string): Omit<SetPlan, "cell"> {
  const s = clean(t);
  const each = /ea\b|\/ea|each/i.test(s);
  const amrap = /amrap/i.test(s);
  const ns = (s.match(/\d+/g) ?? []).map(Number);
  const lo = ns.length ? Math.min(...ns) : null, hi = ns.length ? Math.max(...ns) : null;
  return { reps: s, lo, hi, each, amrap };
}
/** "4X3 @ 25% BW", "5x3/ea @ 10% BW", "X12", "3x8e". */
function parseSetsReps(t: string) {
  const s = clean(t);
  const m = s.match(/^(\d+)?\s*[xX×]\s*(\d+)\s*(\/?\s*e(?:a|ach)?\b)?/);
  if (!m) return null;
  const bw = s.match(/(\d+(?:\.\d+)?)\s*%\s*BW/i);
  return { sets: m[1] ? Number(m[1]) : null, reps: Number(m[2]), each: !!m[3], bwPct: bw ? Number(bw[1]) : null };
}
const isSetsReps = (t: string) => /^\d*\s*[xX×]\s*\d+/.test(clean(t));
const isRirLabel = (t: string) => /^RIR\s*:?$/i.test(clean(t));
const isPlaceholder = (t: string) => /^wk\s*\d+\s*exercise$/i.test(clean(t));

/** Read one tab. Returns null if it doesn't look like one of Spencer's blocks. */
export function parseBlock(g: Grid): SheetBlock | null {
  const V = g.values;
  const rects = g.merges.map(rectOf).filter((x): x is Rect => !!x);
  const mergeAt = (r: number, c: number) => rects.find((m) => r >= m.r0 && r <= m.r1 && c >= m.c0 && c <= m.c1) ?? null;
  const at = (r: number, c: number) => { const m = mergeAt(r, c); return clean(V[m ? m.r0 : r]?.[m ? m.c0 : c]); };
  const own = (r: number, c: number) => clean(V[r]?.[c]); // only the cell itself (not a merge's value)
  const width = Math.max(...V.map((row) => row.length), 0);
  const unclear: string[] = [];

  // day bands
  const days: { n: number; title: string; r: number; c: number }[] = [];
  V.forEach((row, r) => row.forEach((v, c) => { const m = clean(v).match(/^DAY\s*(\d+)\s*\((.+)\)$/i); if (m) days.push({ n: Number(m[1]), title: tidyName(m[2]), r, c }); }));
  if (!days.length) return null;
  days.sort((a, b) => a.c - b.c);

  const titleCell = V.slice(0, 6).flat().map(clean).find((v) => /BLOCK\s*\d/i.test(v) && /WEEK/i.test(v)) ?? "";
  const start = titleCell.match(/Date\s*Start:?\s*([\d/]+)/i)?.[1] ?? null;
  const title = tidyName(titleCell.split(/Weeks?/i)[0].replace(/^\W+|\W+$/g, "")) || g.name;

  const out: BlockDay[] = [];
  for (let di = 0; di < days.length; di++) {
    const d = days[di];
    const c0 = d.c, cEnd = (days[di + 1]?.c ?? width) - 1;
    const find = (re: RegExp, from = d.r) => { for (let r = from; r < V.length; r++) if (re.test(own(r, c0))) return r; return -1; };
    // the value cell to the right of a label (start of the next merge/cell)
    const rightOf = (r: number) => { const m = mergeAt(r, c0); const c = (m ? m.c1 : c0) + 1; const mm = mergeAt(r, c); return c <= cEnd ? a1(mm ? mm.r0 : r, mm ? mm.c0 : c) : null; };
    const rDate = find(/^DATE$/i), rWarm = find(/^WARMUP/i), rPlyo = find(/^JUMPS/i), rRefl = find(/^REFLECTION/i);
    const blockRows: { n: number; r: number }[] = [];
    for (let r = d.r; r < (rRefl > 0 ? rRefl : V.length); r++) { const m = own(r, c0).match(/^BLOCK\s*(\d)$/i); if (m) blockRows.push({ n: Number(m[1]), r }); }
    const day: BlockDay = { n: d.n, title: d.title, dateCell: rDate >= 0 ? rightOf(rDate) : null, reflectionCell: rRefl >= 0 ? rightOf(rRefl) : null, targets: [], exercises: [] };
    const keys = new Set<string>();
    const add = (e: Omit<BlockEx, "key">) => {
      let key = `d${d.n}-${e.section}-${slug(e.raw || e.name)}`; while (keys.has(key)) key += "_2"; keys.add(key);
      day.exercises.push({ ...e, key });
    };

    // warm-up / mobility list
    if (rWarm >= 0) for (let r = rWarm + 1; r < (rPlyo > 0 ? rPlyo : rWarm + 8); r++) {
      const t = own(r, c0); if (!t) continue;
      const m = t.match(/^(.*?)\s+[xX]\s*(\d+)$/);
      const name = tidyName(m ? m[1] : t);
      if (day.exercises.some((x) => x.section === "warmup" && x.name === name)) unclear.push(`Day ${d.n} warm-up lists ${name} twice — kept both (one per side?).`);
      add({ name, raw: t, section: "warmup", note: "", notesCell: null,
        weeks: [0, 1, 2].map(() => ({ text: m ? `×${m[2]}` : "", sets: [{ ...parseReps(m ? m[2] : ""), cell: null }], rir: null, pct: null, bwPct: null, oneRow: true })) });
    }

    // jumps / plyos: header row "EXERCISE | Wk 1 | Wk 2 | Wk 3 | NOTES"
    if (rPlyo >= 0) {
      const hr = rPlyo + 1;
      const wkCols: number[] = [], noteCol = { c: -1 };
      for (let c = c0; c <= cEnd; c++) { const t = own(hr, c); if (/^wk\s*\d/i.test(t)) wkCols.push(c); if (/^notes$/i.test(t)) noteCol.c = c; }
      const end = blockRows[0]?.r ?? hr + 6;
      for (let r = hr + 1; r < end; r++) {
        const t = own(r, c0); if (!t) continue;
        const weeks = [0, 1, 2].map((w) => {
          const txt = wkCols[w] != null ? at(r, wkCols[w]) : "";
          const p = parseSetsReps(txt);
          if (txt && !p) unclear.push(`Day ${d.n} ${tidyName(t)}, week ${w + 1}: "${txt}" — couldn't read sets × reps.`);
          if (p && p.sets == null) unclear.push(`Day ${d.n} ${tidyName(t)}: "${txt}" has no set count — using 3 sets.`);
          const sets = p ? Array.from({ length: p.sets ?? 3 }, () => ({ ...parseReps(`${p.reps}${p.each ? "ea" : ""}`), cell: null })) : [];
          return { text: txt, sets, rir: null, pct: null, bwPct: p?.bwPct ?? null, oneRow: true };
        });
        add({ name: tidyName(t), raw: t, section: "plyo", note: "", notesCell: noteCol.c >= 0 ? (() => { const m = mergeAt(r, noteCol.c); return a1(m ? m.r0 : r, m ? m.c0 : noteCol.c); })() : null, weeks });
      }
    }

    // blocks: header rows (EXERCISE | REPS | RECORD WEIGHTS | NOTES, then WK 1 | REPS | WK 2 | REPS | WK 3) sit under BLOCK 1
    if (blockRows.length) {
      const h1 = blockRows[0].r + 1, h2 = h1 + 1;
      let notesC = -1; const repsC: number[] = [], wtC: number[] = [], pcts: (number | null)[] = [];
      for (let c = c0; c <= cEnd; c++) { const t = own(h1, c); if (/^reps$/i.test(t)) repsC.push(c); if (/^notes$/i.test(t)) notesC = c; }
      for (let c = c0; c <= cEnd; c++) {
        const t = own(h2, c);
        const wk = t.match(/^WK\s*(\d)/i);
        if (wk) { wtC[Number(wk[1]) - 1] = c; pcts[Number(wk[1]) - 1] = num(t.match(/\(([\d.]+)\s*%\)/)?.[1] ?? "") ; }
        else if (/^reps$/i.test(t)) repsC.push(c);
      }
      repsC.sort((a, b) => a - b);
      if (repsC.length < 3 || wtC.filter((x) => x != null).length < 3) unclear.push(`Day ${d.n}: couldn't find the REPS / WK 1–3 columns.`);
      const notesCellAt = (r: number) => { if (notesC < 0) return null; const m = mergeAt(r, notesC); return a1(m ? m.r0 : r, m ? m.c0 : notesC); };
      // a record cell is usable only if it isn't swallowed by a merge with the reps column
      const recCell = (r: number, w: number) => {
        const c = wtC[w]; if (c == null) return null;
        const m = mergeAt(r, c);
        if (m && (m.c0 <= repsC[w] || m.r0 !== r)) return null;
        return a1(r, m ? m.c0 : c);
      };

      const firstData = h2 + 1;
      for (let bi = 0; bi < blockRows.length; bi++) {
        const b = blockRows[bi];
        const from = bi === 0 ? firstData : b.r + 1;
        const to = (blockRows[bi + 1]?.r ?? (rRefl > 0 ? rRefl : V.length)) - 1;
        const section = `block${Math.min(3, b.n)}` as Section;
        type Seg = { raw: string; rows: number[] };
        const segs: Seg[] = [];
        let cur: Seg | null = null;
        for (let r = from; r <= to; r++) {
          const label = at(r, c0);
          if (/^TARGET/i.test(label)) { if (!day.targets.includes(label)) day.targets.push(label); continue; }
          const repTexts = [0, 1, 2].map((w) => own(r, repsC[w]));
          if (!label && repTexts.every((x) => !x)) continue;
          if (repTexts.some(isSetsReps) && cur && cur.rows.some((x) => [0, 1, 2].some((w) => !isSetsReps(own(x, repsC[w])) && own(x, repsC[w])))) {
            // a "3x8" row under a multi-row lift is its own exercise even when it repeats the lift's label
            const prevRaw: string = cur.raw;
            cur = { raw: label && !isPlaceholder(label) && label !== prevRaw ? label : "", rows: [r] }; segs.push(cur); continue;
          }
          if (label && !isPlaceholder(label) && (!cur || (label !== cur.raw && cur.raw))) { cur = { raw: label, rows: [r] }; segs.push(cur); continue; }
          if (label && !isPlaceholder(label) && cur && !cur.raw) { if (!segs.slice(0, -1).some((x) => x.raw === label)) cur.raw = label; cur.rows.push(r); continue; }
          if (!cur) { cur = { raw: "", rows: [r] }; segs.push(cur); continue; }
          cur.rows.push(r);
        }
        const built: BlockEx[] = [];
        for (const [si, s] of segs.entries()) {
          let raw = s.raw;
          if (!raw) {
            // borrow the name from the same row in another day (the template lines up)
            const mine = segs.slice(0, si).map((x) => x.raw);
            const cands = days.filter((x) => x.c !== c0).map((x) => own(s.rows[0], x.c)).filter((t) => t && !isPlaceholder(t) && !/^\d/.test(t) && !mine.includes(t));
            const other = [...cands].sort((a, b) => cands.filter((x) => x === b).length - cands.filter((x) => x === a).length)[0];
            raw = other ?? "Unlabeled exercise";
            unclear.push(`Day ${d.n}, ${section.replace("block", "Block ")}: a "${own(s.rows[0], repsC[0]) || own(s.rows[0], repsC[2])}" row has no exercise name — read as "${tidyName(raw)}".`);
          }
          const weeks: WeekPlan[] = [0, 1, 2].map((w) => {
            const sets: SetPlan[] = []; let rir: string | null = null; let oneRow = false; let text = "";
            for (const r of s.rows) {
              const t = own(r, repsC[w]);
              if (!t) continue;
              if (isRirLabel(t)) { const v = own(r, wtC[w]); if (v) rir = v; continue; }
              if (isSetsReps(t)) {
                const p = parseSetsReps(t)!; oneRow = true; text = t;
                const cell = recCell(r, w);
                for (let i = 0; i < (p.sets ?? 1); i++) sets.push({ ...parseReps(`${p.reps}${p.each ? "ea" : ""}`), cell: i === 0 ? cell : null });
                continue;
              }
              sets.push({ ...parseReps(t), cell: recCell(r, w) });
            }
            if (!text) text = sets.map((x) => x.reps).join(" · ");
            return { text, sets, rir, pct: section === "block1" && si === 0 ? pcts[w] ?? null : null, bwPct: null, oneRow };
          });
          // an "RIR:" that sits on a "3x8" row belongs to the lift above it
          const prev = built[built.length - 1];
          if (prev && weeks.some((w) => w.oneRow)) weeks.forEach((w, i) => { if (w.rir && !w.oneRow) { if (!prev.weeks[i].rir) prev.weeks[i].rir = w.rir; w.rir = null; } });
          // "3x8" rows often skip week 2 (merged in the template): same as week 1 when weeks 1 and 3 match
          if (weeks[0].oneRow) for (const w of [1, 2]) if (!weeks[w].sets.length) {
            weeks[w] = { ...weeks[0], rir: null, sets: weeks[0].sets.map((x, i) => ({ ...x, cell: i === 0 ? recCell(s.rows[0], w) : null })) };
            unclear.push(`Day ${d.n} ${tidyName(raw)}: week ${w + 1} is blank — using week 1's ${weeks[0].text}.`);
          }
          if (!weeks.some((w) => w.sets.length)) continue;
          for (const w of weeks) if (w.sets.some((x) => x.lo == null && !x.amrap)) unclear.push(`Day ${d.n} ${tidyName(raw)}: "${w.text}" has a set without a rep number.`);
          const note = s.rows.map((r) => (notesC >= 0 ? stripApp(at(r, notesC)) : "")).find(Boolean) ?? "";
          const ex = { name: tidyName(raw), raw, section, note, notesCell: notesCellAt(s.rows[0]), weeks };
          add(ex); built.push(day.exercises[day.exercises.length - 1]);
        }
      }
    }
    // the RIR / RPE scale legend under the day (what "RIR 0-1" feels like)
    const rScale = find(/^(RIR|RPE)\s*SCALE$/i, rRefl > 0 ? rRefl : d.r);
    if (rScale >= 0) {
      const rows: { label: string; value: string }[] = [];
      const left: { label: string; value: string }[] = [], right: { label: string; value: string }[] = [];
      for (let r = rScale; r < Math.min(V.length, rScale + 6); r++) {
        const cells: string[] = [];
        for (let c = c0 + 1; c <= cEnd; c++) { const t = own(r, c); if (t) cells.push(t); }
        if (!cells.length) continue;
        if (cells[0] && cells[1]) left.push({ label: tidyName(cells[0]), value: cells[1].replace(/\s+/g, "") });
        if (cells[2] && cells[3]) right.push({ label: tidyName(cells[2]), value: cells[3].replace(/\s+/g, "") });
      }
      rows.push(...left, ...right);
      if (rows.length) day.scale = { kind: /RPE/i.test(own(rScale, c0)) ? "RPE" : "RIR", rows };
    }
    out.push(day);
  }
  const sig = JSON.stringify(out.map((d) => [d.n, d.title, d.scale?.rows ?? null, d.exercises.map((e) => [e.key, e.note, e.weeks.map((w) => [w.text, w.sets.map((s) => s.reps), w.rir, w.pct, w.bwPct])])]));
  return { tab: g.name, gid: g.gid, title, start, weeks: 3, days: out, unclear: groupUnclear([...new Set(unclear)]), sig: hash(sig) };
}

function hash(s: string) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }

/** Parse a CSV export (no merge info) into a grid. */
export function csvGrid(csv: string, name = "Sheet1", gid: number | null = null): Grid {
  const rows: string[][] = []; let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (q) { if (ch === '"') { if (csv[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && csv[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { name, gid, values: rows, merges: [] };
}

// ---------- the plan for one session, and what differs between two reads

export const dayKey = (w: number, d: number) => `w${w}d${d}`;
export const SECTION_LABEL: Record<Section, string> = { warmup: "Warm-up / mobility", plyo: "Jumps & plyos", block1: "Block 1", block2: "Block 2", block3: "Block 3" };

/** Ordered sessions: Week 1 Day 1…4, Week 2 Day 1…4, … */
export function sessions(b: SheetBlock) {
  const out: { week: number; day: number; title: string }[] = [];
  for (let w = 1; w <= b.weeks; w++) for (const d of b.days) out.push({ week: w, day: d.n, title: d.title });
  return out;
}

/** What changed in Spencer's sheet since last read, in plain words. */
export function diffBlocks(a: SheetBlock, b: SheetBlock): string[] {
  const out: string[] = [];
  for (const db of b.days) {
    const da = a.days.find((x) => x.n === db.n);
    if (!da) { out.push(`New Day ${db.n}: ${db.title}.`); continue; }
    for (const eb of db.exercises) {
      const ea = da.exercises.find((x) => x.key === eb.key);
      if (!ea) { out.push(`Day ${db.n}: added ${eb.name}.`); continue; }
      eb.weeks.forEach((w, i) => {
        const v = ea.weeks[i];
        if (v && (v.text !== w.text || v.rir !== w.rir || v.pct !== w.pct)) out.push(`Day ${db.n} ${eb.name}, week ${i + 1}: ${v.text || "—"} → ${w.text || "—"}${w.rir !== v.rir ? ` (RIR ${w.rir ?? "—"})` : ""}.`);
      });
      if (ea.note !== eb.note) out.push(`Day ${db.n} ${eb.name}: note now "${eb.note}".`);
    }
    for (const ea of da.exercises) if (!db.exercises.some((x) => x.key === ea.key)) out.push(`Day ${db.n}: removed ${ea.name}.`);
  }
  return out;
}

// ---------- loads

export type Loads = { benchMax?: number | null; squatMax?: number | null; bodyweightLb?: number | null };
const round5 = (x: number) => Math.round(x / 5) * 5;
/** Which max a speed lift's % is of. */
export const maxFor = (name: string): "benchMax" | "squatMax" | null => (/bench/i.test(name) ? "benchMax" : /squat/i.test(name) ? "squatMax" : null);
/** The weight to use this week for % lifts and bodyweight-loaded jumps (never shows her bodyweight). */
export function loadFor(e: BlockEx, w: WeekPlan, loads: Loads): { lb: number | null; label: string | null } {
  if (w.pct != null) {
    const k = maxFor(e.name); const max = k ? loads[k] : null;
    if (!max) return { lb: null, label: `${w.pct}% of max — add her max in Spencer setup` };
    const lb = round5((max * w.pct) / 100);
    return { lb, label: `${lb} lb (${w.pct}%) — move it fast` };
  }
  if (w.bwPct != null) {
    if (!loads.bodyweightLb) return { lb: null, label: "Load set by Dad" };
    const total = (loads.bodyweightLb * w.bwPct) / 100;
    const per = Math.max(5, Math.round(total / 2 / 2.5) * 2.5);
    return { lb: per, label: `2 × ${per} lb dumbbells` };
  }
  return { lb: null, label: null };
}
/** Estimated 1-rep max from a set (Epley), for when her max isn't known. */
export const e1rm = (lb: number, reps: number) => (reps <= 1 ? lb : lb * (1 + reps / 30));

/** "Day 1 X: …", "Day 2 X: …" → "Days 1, 2 X: …" so the list for Spencer stays short. */
function groupUnclear(list: string[]) {
  const groups = new Map<string, number[]>(); const order: string[] = [];
  for (const u of list) {
    const m = u.match(/^Day (\d+)(,?) (.*)$/);
    const k = m ? `${m[2]}|${m[3]}` : `|${u}`;
    if (!groups.has(k)) { groups.set(k, []); order.push(k); }
    if (m) groups.get(k)!.push(Number(m[1]));
  }
  return order.map((k) => { const [comma, rest] = [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)]; const ds = groups.get(k)!;
    return ds.length ? `${ds.length > 1 ? `Days ${ds.join(", ")}` : `Day ${ds[0]}`}${comma} ${rest}` : rest; });
}

/** The scale row for a reps-in-reserve value (or the RPE equivalent, 10 − RIR, on RPE-scale days). */
export function scaleLabel(scale: Scale | null | undefined, rir: number): string | null {
  if (!scale) return null;
  const v = scale.kind === "RPE" ? 10 - rir : rir;
  const hits = scale.rows.filter((r) => {
    const m = r.value.match(/^([\d.]+)(?:-([\d.]+))?(\+)?$/);
    if (!m) return false;
    const lo = Number(m[1]), hi = m[3] ? Infinity : Number(m[2] ?? m[1]);
    return v >= lo && v <= hi;
  });
  return hits.length ? `${hits.map((h) => h.label).join(" / ")}${scale.kind === "RPE" ? ` (RPE ${v})` : ""}` : null;
}
