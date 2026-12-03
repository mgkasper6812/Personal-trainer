"use client";
import { useEffect } from "react";

export default function SwRegister() {
  useEffect(() => {
    // A page restored from the back/forward cache could be from the other side of the app — reload it.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    window.addEventListener("pageshow", onShow);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  return null;
}
