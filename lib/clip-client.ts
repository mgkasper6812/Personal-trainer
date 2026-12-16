"use client";
import { upload, uploadPresigned } from "@vercel/blob/client";
import { MAX_CLIP_MB, playSrc, type Clip } from "./clips";

let mode: Promise<string> | null = null;
const uploadMode = () => (mode ??= fetch("/api/clips/upload").then((r) => r.json()).then((j) => j.mode as string).catch(() => "none"));

const extOf = (f: File) => (f.name.match(/\.(mov|mp4|m4v|webm)$/i)?.[1] ?? (f.type.includes("quicktime") ? "mov" : "mp4")).toLowerCase();

/** Upload a video straight from the phone. Returns the stored pathname. */
export async function uploadVideo(file: File, onProgress: (pct: number) => void): Promise<string> {
  if (file.size > MAX_CLIP_MB * 1024 * 1024) throw new Error(`That clip is over ${MAX_CLIP_MB} MB. Trim it in Photos (or record in 1080p) and try again.`);
  const m = await uploadMode();
  const name = `clips/${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().slice(0, 8)}.${extOf(file)}`;
  if (m === "r2") {
    const ct = file.type || (extOf(file) === "mov" ? "video/quicktime" : "video/mp4");
    const r = await fetch("/api/clips/upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "r2", pathname: name }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.url) throw new Error(j.error ?? "Couldn't start the upload.");
    await new Promise<void>((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open("PUT", j.url);
      x.setRequestHeader("content-type", ct);
      x.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
      x.onload = () => (x.status < 300 ? resolve() : reject(new Error(`Upload failed (${x.status}). The clip is still in your Photos — try again.`)));
      x.onerror = () => reject(new Error("Upload failed — check the connection. The clip is still in your Photos."));
      x.send(file);
    });
    return name;
  }
  if (m === "blob" || m === "presigned") {
    const r = await (m === "presigned" ? uploadPresigned : upload)(name, file, {
      access: "private", handleUploadUrl: "/api/clips/upload", contentType: file.type || "video/mp4",
      multipart: file.size > 25 * 1024 * 1024, onUploadProgress: (e) => onProgress(e.percentage),
    });
    return r.pathname;
  }
  if (m !== "local") throw new Error("Video storage isn't connected yet — ask Dad to connect Vercel Blob.");
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("PUT", `/api/clips/local?name=${encodeURIComponent(name)}`);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress((e.loaded / e.total) * 100);
    x.onload = () => { try { const j = JSON.parse(x.responseText); x.status < 300 ? resolve(j.pathname) : reject(new Error(j.error ?? "Upload failed")); } catch { reject(new Error("Upload failed")); } };
    x.onerror = () => reject(new Error("Upload failed — check the connection."));
    x.send(file);
  });
}

function loadVideo(src: string, timeoutMs = 12000): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    // iPhone Safari won't load a video that isn't in the page: park it out of sight
    v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
    document.body.appendChild(v);
    let settled = false;
    const finish = (ok: boolean) => { if (settled) return; settled = true; clearTimeout(timer); if (ok) resolve(v); else { v.remove(); reject(new Error("Couldn't open that video.")); } };
    const timer = setTimeout(() => finish(false), timeoutMs);
    v.onloadeddata = () => finish(true);
    v.onerror = () => finish(false);
    v.src = src; v.load();
    // nudges Safari to actually fetch the data
    v.play().then(() => v.pause()).catch(() => {});
  });
}
const seek = (v: HTMLVideoElement, t: number) => new Promise<void>((res) => {
  const done = () => { v.removeEventListener("seeked", done); res(); };
  v.addEventListener("seeked", done); v.currentTime = Math.max(0, Math.min(t, (v.duration || t) - 0.01));
  setTimeout(done, 3000);
});
function frame(v: HTMLVideoElement, width: number, q: number) {
  const c = document.createElement("canvas");
  const r = v.videoWidth ? width / v.videoWidth : 1;
  c.width = Math.round((v.videoWidth || width) * Math.min(1, r)); c.height = Math.round((v.videoHeight || width) * Math.min(1, r));
  c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", q);
}

/** A small still for the clip list, and the clip's length. */
export async function posterAndDuration(file: File): Promise<{ poster: string | null; duration: number | null; frames: { t: number; img: string }[] }> {
  const url = URL.createObjectURL(file);
  let v: HTMLVideoElement | null = null;
  try {
    v = await loadVideo(url);
    const duration = Number.isFinite(v.duration) ? Math.round(v.duration * 10) / 10 : null;
    await seek(v, Math.min(0.5, (v.duration || 1) / 2));
    const poster = frame(v, 360, 0.7);
    // a few small stills across the clip, saved with it, so the coach and highlight maker never have to reload the video
    const frames: { t: number; img: string }[] = [];
    if (duration) for (const f of [0.12, 0.3, 0.5, 0.7, 0.88]) { const t = Math.round(duration * f * 100) / 100; await seek(v, t); frames.push({ t, img: frame(v, 320, 0.55) }); }
    return { poster, duration, frames };
  } catch { return { poster: null, duration: null, frames: [] }; } finally { v?.remove(); URL.revokeObjectURL(url); }
}

/** Frames for the coach: around her mark (contact/release) if set, else spread across the clip. */
export async function grabFrames(c: Clip, n = 8): Promise<string[]> {
  const v = await loadVideo(`${playSrc(c)}&proxy=1`);
  const d = v.duration || c.duration || 2;
  const times = c.mark != null
    ? Array.from({ length: n }, (_, i) => c.mark! - 0.7 + (i * 1.1) / (n - 1))
    : Array.from({ length: n }, (_, i) => (d * (i + 0.5)) / n);
  const out: string[] = [];
  try { for (const t of times.filter((t) => t >= 0 && t <= d)) { await seek(v, t); out.push(frame(v, 640, 0.75)); } } finally { v.remove(); }
  return out;
}

/** Opens the iPhone share sheet with the clip — pick the shared album (or Save Video). */
export async function shareFile(file: File, title = "Practice clip") {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share || !nav.canShare?.({ files: [file] })) throw new Error("This browser can't share videos — save it from the Camera roll instead.");
  try { await nav.share({ files: [file], title }); return true; } catch (e) { if ((e as Error).name === "AbortError") return false; throw e; }
}

/** Fetch a stored clip back as a file (to put in the album or send to a coach). */
export async function clipFile(c: Clip) {
  const r = await fetch(`${playSrc(c)}&proxy=1`);
  if (!r.ok) throw new Error("Couldn't load the clip.");
  const b = await r.blob();
  const ext = c.pathname.match(/\.(\w+)$/)?.[1] ?? "mp4";
  return new File([b], `maicie-${c.date}-${c.kind}.${ext}`, { type: c.contentType || b.type });
}

/** Small stills at given times (for the coach to choose the best seconds of each clip). */
export async function framesAt(c: Clip, times: number[], width = 320): Promise<{ t: number[]; images: string[] }> {
  const v = await loadVideo(`${playSrc(c)}&proxy=1`);
  const d = v.duration || c.duration || 2;
  const ts = times.filter((t) => t >= 0 && t <= d);
  const images: string[] = [];
  try { for (const t of ts) { await seek(v, t); images.push(frame(v, width, 0.6)); } } finally { v.remove(); }
  return { t: ts, images };
}

export { loadVideo, seek };
