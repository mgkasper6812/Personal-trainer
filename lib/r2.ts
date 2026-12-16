// Cloudflare R2 (S3-compatible) for clip videos: free downloads, so replaying clips and building
// highlight videos costs nothing. Requests are signed here (AWS Signature V4, query-string form),
// so the phone uploads straight to the bucket and plays from it with short-lived links.
import { createHash, createHmac } from "node:crypto";

const env = () => ({
  account: process.env.R2_ACCOUNT_ID?.trim() ?? "",
  key: process.env.R2_ACCESS_KEY_ID?.trim() ?? "",
  secret: process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "",
  bucket: process.env.R2_BUCKET?.trim() ?? "",
  endpoint: process.env.R2_ENDPOINT?.trim() ?? "", // optional override (local testing); normally <account>.r2.cloudflarestorage.com
});
export const r2Ready = () => { const e = env(); return !!(e.account && e.key && e.secret && e.bucket); };

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const hmac = (k: Buffer | string, s: string) => createHmac("sha256", k).update(s).digest();

/** A presigned URL for one operation on one object. `now` is only for tests. */
export function r2Url(method: "GET" | "PUT" | "HEAD" | "DELETE", key: string, expiresSec = 3600, now = new Date()): string {
  const e = env();
  const base = e.endpoint ? new URL(e.endpoint) : null;
  const host = base ? base.host : `${e.account}.r2.cloudflarestorage.com`;
  const uri = `/${enc(e.bucket)}/${key.split("/").map(enc).join("/")}`;
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const day = amzDate.slice(0, 8);
  const scope = `${day}/auto/s3/aws4_request`;
  const q: [string, string][] = [
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${e.key}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.round(expiresSec))))],
    ["X-Amz-SignedHeaders", "host"],
  ];
  const query = q.map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join("&");
  const canonical = [method, uri, query, `host:${host}`, "", "host", "UNSIGNED-PAYLOAD"].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonical)].join("\n");
  const kSign = hmac(hmac(hmac(hmac(`AWS4${e.secret}`, day), "auto"), "s3"), "aws4_request");
  const sig = createHmac("sha256", kSign).update(toSign).digest("hex");
  return `${base ? base.protocol : "https:"}//${host}${uri}?${query}&X-Amz-Signature=${sig}`;
}

/** Size and type of an uploaded object, or null if it isn't there. */
export async function r2Head(key: string): Promise<{ size: number; contentType: string } | null> {
  const r = await fetch(r2Url("HEAD", key, 300), { method: "HEAD", cache: "no-store" }).catch(() => null);
  if (!r?.ok) return null;
  return { size: Number(r.headers.get("content-length") ?? 0), contentType: r.headers.get("content-type") ?? "video/mp4" };
}

export async function r2Delete(key: string) {
  const r = await fetch(r2Url("DELETE", key, 300), { method: "DELETE" }).catch((e) => { console.error("r2 delete", e); return null; });
  if (r && !r.ok && r.status !== 404) console.error("r2 delete", r.status, await r.text().catch(() => ""));
}

/** Upload bytes from the server (moving old clips over, and the connection check). */
export async function r2Put(key: string, data: ArrayBuffer | Uint8Array, contentType: string) {
  const r = await fetch(r2Url("PUT", key, 900), { method: "PUT", body: data as BodyInit, headers: { "content-type": contentType } });
  if (!r.ok) throw new Error(`R2 upload failed (${r.status}): ${(await r.text().catch(() => "")).slice(0, 200)}`);
}

/** Can the app write, read and delete in the bucket? Plain-language result for Dad. */
export async function r2Check(): Promise<{ ok: boolean; msg: string }> {
  if (!r2Ready()) return { ok: false, msg: "R2 isn't set up: add R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET in Vercel, then redeploy." };
  const key = `clips/check-${Date.now()}.txt`;
  try {
    await r2Put(key, new TextEncoder().encode("ok"), "text/plain");
    const h = await r2Head(key);
    if (!h) return { ok: false, msg: "Wrote a test file but couldn't read it back. Check the token has Object Read & Write on this bucket." };
    await r2Delete(key);
    return { ok: true, msg: "R2 is connected: the app can save, play and delete clips." };
  } catch (e) {
    const m = (e as Error).message;
    return { ok: false, msg: /AccessDenied/.test(m) ? `The keys work, but the token isn't allowed to write to this bucket — give it Object Read & Write on the bucket named in R2_BUCKET. (${m})`
      : /length|SignatureDoesNotMatch|InvalidAccessKeyId/.test(m) ? `R2 refused the keys — re-copy the Access Key ID (32 characters) and Secret Access Key (64). (${m})`
      : /404|NoSuchBucket/.test(m) ? `No bucket by that name — check R2_BUCKET. (${m})` : m };
  }
}
