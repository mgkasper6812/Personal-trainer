"use client";
import Link from "next/link";
import type { WeighIn } from "@/lib/weigh-in";
import { IconClose } from "./icons";

export function weighInTitle(w: WeighIn) {
  if (w.tone === "loss") return `Down ${Math.abs(w.change ?? 0)} lb 🎉`;
  if (w.tone === "gain") return `Up ${w.change} lb — you've got this`;
  if (w.tone === "same") return "Holding steady";
  return "Baseline set";
}

/** The coach's reaction to a weigh-in: a celebration for a loss, encouragement for a gain. */
export default function WeighInCard({ w, onClose, link = true }: { w: WeighIn; onClose?: () => void; link?: boolean }) {
  return (
    <section className={`card weighin ${w.tone}`}>
      <div className="row between" style={{ flexWrap: "nowrap" }}>
        <span className="eyebrow">Coach · {w.lb} lb weigh-in</span>
        {onClose && <button className="link" aria-label="Dismiss" onClick={onClose}><IconClose size={16} /></button>}
      </div>
      <h3 style={{ margin: "4px 0 6px" }}>{weighInTitle(w)}</h3>
      <p style={{ margin: 0 }}>{w.message}</p>
      {link && <Link href="/progress" className="small" style={{ display: "inline-block", marginTop: 8 }}>See your trend ›</Link>}
    </section>
  );
}
