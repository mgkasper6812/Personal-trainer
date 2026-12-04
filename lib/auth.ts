import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";
import { db } from "./db";
import { loadCustomExercises } from "./custom-exercises";
import type { PublicUser, Role, User } from "./types";

const COOKIE = "ft_session";
const MAX_AGE = 60 * 60 * 24 * 90; // 90 days — this lives on family phones

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET is not set.");
    return new TextEncoder().encode("dev-only-secret-do-not-use-in-production");
  }
  return new TextEncoder().encode(s);
}

export const publicUser = ({ passHash: _p, ...u }: User): PublicUser => u;

export async function getUser(id: string) {
  return db().get<User>(`user:${id}`);
}

export async function listUsers(): Promise<User[]> {
  const ids = (await db().get<string[]>("family:members")) ?? [];
  const users = await Promise.all(ids.map(getUser));
  return users.filter((u): u is User => !!u);
}

export async function familyExists() {
  return ((await db().get<string[]>("family:members")) ?? []).length > 0;
}

export async function createUser(input: { name: string; username: string; password: string; role: Role }) {
  const username = input.username.trim().toLowerCase();
  if (!/^[a-z0-9_.-]{2,32}$/.test(username)) throw new Error("Username: 2–32 letters, numbers, . _ -");
  if (input.password.length < 6) throw new Error("Password must be at least 6 characters.");
  if (await db().get(`username:${username}`)) throw new Error("That username is taken.");
  const user: User = {
    id: crypto.randomUUID(),
    name: input.name.trim() || username,
    username,
    role: input.role,
    passHash: await bcrypt.hash(input.password, 10),
    createdAt: new Date().toISOString(),
  };
  await db().set(`user:${user.id}`, user);
  await db().set(`username:${username}`, user.id);
  const members = (await db().get<string[]>("family:members")) ?? [];
  await db().set("family:members", [...members, user.id]);
  return user;
}

/** Change a login's name, username or password (a parent manages the family's logins). */
export async function updateLogin(id: string, input: { name?: string; username?: string; password?: string }) {
  const user = await getUser(id);
  if (!user) throw new Error("Account not found.");
  const next = { ...user };
  if (input.name != null && input.name.trim()) next.name = input.name.trim().slice(0, 40);
  if (input.username != null && input.username.trim().toLowerCase() !== user.username) {
    const username = input.username.trim().toLowerCase();
    if (!/^[a-z0-9_.-]{2,32}$/.test(username)) throw new Error("Username: 2–32 letters, numbers, . _ -");
    if (await db().get(`username:${username}`)) throw new Error("That username is taken.");
    await db().set(`username:${username}`, user.id);
    await db().del(`username:${user.username}`);
    next.username = username;
  }
  if (input.password) {
    if (input.password.length < 6) throw new Error("Password must be at least 6 characters.");
    next.passHash = await bcrypt.hash(input.password, 10);
  }
  await db().set(`user:${id}`, next);
  return next;
}

export async function verifyLogin(username: string, password: string) {
  const id = await db().get<string>(`username:${username.trim().toLowerCase()}`);
  const user = id ? await getUser(id) : null;
  if (!user || !(await bcrypt.compare(password, user.passHash))) return null;
  return user;
}

export async function startSession(userId: string) {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(secret());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function endSession() {
  (await cookies()).delete(COOKIE);
  (await cookies()).delete(VIEW_COOKIE);
}

// A parent can switch the whole app to a family member's side ("view as") and back.
const VIEW_COOKIE = "ft_view_as";
export async function setViewAs(id: string | null) {
  const c = await cookies();
  if (!id) c.delete(VIEW_COOKIE);
  else c.set(VIEW_COOKIE, id, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 60 * 60 * 12 });
}

/** The signed-in person, or — while a parent is viewing a family member's app — that member (with viewedBy set). */
export async function currentUser(): Promise<User | null> {
  const me = await sessionUser();
  if (!me || me.role !== "parent") return me;
  const as = (await cookies()).get(VIEW_COOKIE)?.value;
  if (!as || as === me.id) return me;
  const ids = (await db().get<string[]>("family:members")) ?? [];
  const target = ids.includes(as) ? await getUser(as) : null;
  return target ? { ...target, viewedBy: me.id, viewerName: me.name } : me;
}

/** The person actually signed in on this phone (ignores "view as"). */
export async function sessionUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    const [u] = await Promise.all([getUser(payload.sub), loadCustomExercises()]);
    return u;
  } catch {
    return null;
  }
}

/** For API routes: returns the user or a 401 Response. */
export async function requireUser(): Promise<User | Response> {
  const u = await currentUser();
  return u ?? Response.json({ error: "Not signed in" }, { status: 401 });
}

/** Parent can act on any family member; others only on themselves. */
export async function resolveTarget(me: User, targetId: string | null): Promise<User | null> {
  if (!targetId || targetId === me.id) return me;
  if (me.role !== "parent") return null;
  return getUser(targetId);
}

/** Dad: signed in as the parent, or a parent viewing a family member's app. */
export const actsAsParent = (u: { role: string; viewedBy?: string }) => u.role === "parent" || !!u.viewedBy;
