import { CoachError } from "./coach";

export const ok = (data: unknown) => Response.json(data);
export const bad = (error: string, status = 400) => Response.json({ error }, { status });

export async function body<T = Record<string, unknown>>(req: Request): Promise<Partial<T>> {
  try {
    return (await req.json()) as Partial<T>;
  } catch {
    return {};
  }
}

/** Wrap a route handler so coach/validation errors come back as JSON messages. */
export function handle(fn: (req: Request) => Promise<Response>) {
  return async (req: Request) => {
    try {
      return await fn(req);
    } catch (e) {
      if (e instanceof CoachError) return bad(e.message, 502);
      console.error(e);
      return bad(e instanceof Error ? e.message : "Something went wrong", 500);
    }
  };
}

/** Parse up to `max` image data URLs (jpeg/png/webp), 4 MB total. */
export function dataImages(list: unknown, max = 4) {
  const out: { mediaType: "image/jpeg" | "image/png" | "image/webp"; data: string }[] = [];
  let total = 0;
  for (const r of Array.isArray(list) ? list.slice(0, max) : []) {
    const m = typeof r === "string" ? r.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!m) continue;
    total += m[2].length * 0.75;
    if (total > 4.5 * 1024 * 1024) throw new Error("Those images are too big — try fewer or smaller screenshots.");
    out.push({ mediaType: m[1] as "image/jpeg", data: m[2] });
  }
  return out;
}
