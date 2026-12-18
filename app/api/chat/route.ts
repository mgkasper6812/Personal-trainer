import { requireUser } from "@/lib/auth";
import { chatDay, chatDays, chatTurn, getChat, markSeen, newChat, searchChat, unreadCount, type ChatImage } from "@/lib/chat";
import { isDate } from "@/lib/dates";
import { bad, body, handle, ok } from "@/lib/http";

export const maxDuration = 120;

// Chats are private to their owner (a parent can't read Maicie's).
// ?unread=1 → just the count of new coach messages (for the tab badge); otherwise the conversation, marked as read.
export const GET = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const q = new URL(req.url).searchParams;
  if (q.get("unread")) return ok({ unread: unreadCount(await getChat(me.id)) });
  if (q.get("latest")) {
    const st = await getChat(me.id);
    return ok({ latest: [...st.display].reverse().find((l) => l.role === "coach") ?? null, unread: unreadCount(st) });
  }
  // History: ?days=1 → the list of days; ?day=YYYY-MM-DD → that day's messages; ?q=… → search
  if (q.get("days")) return ok({ days: await chatDays(me.id) });
  const day = q.get("day");
  if (day) return isDate(day) ? ok({ lines: await chatDay(me.id, day) }) : bad("Bad date");
  if (q.get("q") != null) return ok({ results: await searchChat(me.id, q.get("q")!.slice(0, 100)) });
  const st = await markSeen(me.id);
  const days = await chatDays(me.id);
  return ok({ display: st.display, history: days.length });
});

export const POST = handle(async (req) => {
  const me = await requireUser();
  if (me instanceof Response) return me;
  const b = await body<{ text: string; date: string; images: string[]; action?: string }>(req);
  if (b.action === "new") return ok({ display: (await newChat(me.id)).display, history: (await chatDays(me.id)).length });
  const raw = Array.isArray(b.images) ? b.images : [];
  if (raw.length > 4) return bad("Up to 4 photos at a time");
  const images: ChatImage[] = [];
  let total = 0;
  for (const r of raw) {
    const m = typeof r === "string" ? r.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/) : null;
    if (!m) return bad("Attach JPG or PNG photos");
    total += m[2].length;
    images.push({ mediaType: m[1] as ChatImage["mediaType"], data: m[2] });
  }
  if (total > 4_000_000) return bad("Those photos are too large together — try fewer");
  let text = typeof b.text === "string" ? b.text.trim().slice(0, 2000) : "";
  if (!text && images.length) text = images.length > 1 ? "What do you see in these?" : "What do you see here?";
  if (!text) return bad("Say something first");
  const date = isDate(b.date) ? b.date : new Date().toISOString().slice(0, 10);
  return ok({ display: (await chatTurn(me, text, date, images)).display });
});
