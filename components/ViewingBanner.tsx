"use client";
import { useState } from "react";

/** Switch the app to another family member's side, or back. Always a full reload so the theme, tabs and data are fresh. */
export async function switchSide(id: string | null, to = "/today") {
  await fetch("/api/view-as", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }), cache: "no-store" });
  location.replace(to);
}

export default function ViewingBanner({ name, viewer }: { name: string; viewer: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="viewing-bar" role="status">
      <span>Viewing <b>{name}</b>&rsquo;s app</span>
      <button disabled={busy} onClick={() => { setBusy(true); switchSide(null).catch(() => setBusy(false)); }}>{busy ? "Switching…" : `Back to ${viewer}`}</button>
    </div>
  );
}
