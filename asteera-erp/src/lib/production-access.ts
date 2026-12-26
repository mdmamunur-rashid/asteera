import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { canAccess, getDefaultLandingRoute, getSession, resolvePermissions, type Session } from "./auth";

/** The signed-in user with the permissions saved right now, so a change in Users applies without logging in again. */
async function liveSession(): Promise<Session | null> {
  const s = await getSession();
  if (!s) return null;
  const [u] = await db.select().from(schema.users).where(eq(schema.users.id, s.uid)).limit(1);
  if (!u || u.status === "Inactive") return null;
  return { uid: u.id, name: u.name, role: u.role, permissions: resolvePermissions(u.role, u.permissions) };
}

/** Sends the user elsewhere unless they hold the permission. */
export async function requireProduction(mod: "production-log" | "production-summary"): Promise<Session> {
  const s = await liveSession();
  if (!s) redirect("/login");
  if (!canAccess(s, mod)) redirect(getDefaultLandingRoute(s));
  return s;
}
