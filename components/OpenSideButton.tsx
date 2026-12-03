"use client";
import { useState } from "react";
import { switchSide } from "./ViewingBanner";

export default function OpenSideButton({ id, name, className = "", children }: { id: string; name: string; className?: string; children?: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  return (
    <button className={className} disabled={busy} onClick={() => { setBusy(true); switchSide(id).catch(() => setBusy(false)); }}>
      {busy ? "Opening…" : children ?? `Open ${name}'s app`}
    </button>
  );
}
