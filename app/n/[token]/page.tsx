import type { Metadata } from "next";
import { getUser } from "@/lib/auth";
import { fmtNum, levelStatus } from "@/lib/numbers";
import { athleteForShare, athleteProfile, metricsFor } from "@/lib/numbers-data";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Player numbers", robots: { index: false, follow: false } };

// Public, read-only numbers card for college coaches (only when the family turns the link on).
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const uid = /^[a-f0-9]{20}$/.test(token) ? await athleteForShare(token) : null;
  const user = uid ? await getUser(uid) : null;
  if (!user) return <main data-side="athlete"><h1>Not found</h1><p className="muted">This link was turned off.</p></main>;
  const p = await athleteProfile(user);
  const metrics = (await metricsFor(user.id, p)).filter((m) => m.best != null);
  const date = (d: string | null) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "self-reported");
  return (
    <main className="public-card" data-side="athlete" style={{ paddingBottom: 40 }}>
      <section className="player-card">
        <div className="pc-name">{user.name}</div>
        <div className="pc-meta">{[p?.position, p?.gradYear && `Class of ${p.gradYear}`, p?.bats && `Bats ${p.bats} / Throws ${p.throws}`].filter(Boolean).join(" · ")}</div>
      </section>
      <section className="card">
        {metrics.map((m) => {
          const st = levelStatus(m, m.best);
          return (
            <div key={m.key} className="rec-row">
              <span><b>{m.label}</b><span className="small muted">{date(m.bestDate)}{st?.reached ? ` · ${st.reached.label} range` : ""}</span></span>
              <span className="rec-val">{fmtNum(m.best, m.decimals)} {m.unit}</span>
            </div>
          );
        })}
        {!metrics.length && <p className="muted">No numbers yet.</p>}
      </section>
      <p className="small muted">Logged in training (radar, Blast sensor and stopwatch). Dated numbers were recorded on that date.</p>
    </main>
  );
}
