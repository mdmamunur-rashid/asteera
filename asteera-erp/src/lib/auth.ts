import { SignJWT, jwtVerify } from "jose";
import { cookies, headers } from "next/headers";

const COOKIE = "asteera_session";
const key = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? "dev-only-secret-change-me");

export const ALL_MODULES = [
  "dashboard", "inventory", "suppliers", "purchases", "sales",
  "expenses", "payroll", "production", "production-log", "production-summary", "fabrics", "ledger", "users", "settings", "profile",
] as const;

export const ROLE_DEFAULTS: Record<string, string[]> = {
  admin: [...ALL_MODULES],
  employee: ["dashboard", "inventory", "sales", "purchases", "profile"],
  moderator: ["dashboard", "sales", "expenses", "profile"],
  staff: ["dashboard", "inventory", "sales", "expenses", "profile"],
  user: ["dashboard", "expenses", "profile"],
};

/** Checkbox names on the Users page where the key alone does not say enough. */
export const MODULE_LABELS: Record<string, string> = {
  "production-log": "production log (can add / edit work)",
  "production-summary": "production summary (can view)",
};

/** Saved with a user's permissions once the two production checkboxes above existed for them. */
export const PERMS_VERSION = "perm-v2";

export type Session = { uid: number; name: string; role: string; permissions: string[] };

export function resolvePermissions(role: string, rawJson?: string | null): string[] {
  if (rawJson && rawJson.trim().startsWith("[")) {
    try {
      const arr = JSON.parse(rawJson);
      if (Array.isArray(arr)) {
        const perms = arr.map(String);
        // Saved before log and summary had their own checkboxes: "production" meant both.
        if (perms.includes("production") && !perms.includes(PERMS_VERSION)) perms.push("production-log", "production-summary");
        return perms;
      }
    } catch { /* fall through */ }
  }
  return ROLE_DEFAULTS[role.toLowerCase()] ?? ROLE_DEFAULTS.staff;
}

/** Product cost (P. Price), and the profit and stock value worked out from it, are for admins only. */
export function canSeeCost(s: Session | null): boolean {
  return s?.role.toLowerCase() === "admin";
}

export function canAccess(s: Session | null, mod: string): boolean {
  if (!s) return false;
  if (s.role.toLowerCase() === "admin") return true;
  return s.permissions.includes(mod);
}

export function extractAllowedPages(permissions: string[]): string[] {
  return permissions
    .filter((p) => p.startsWith("page:"))
    .map((p) => p.slice(5).trim())
    .filter(Boolean);
}

export function getAllowedPages(s: Session | null, allPages: string[]): string[] {
  if (!s || s.role.toLowerCase() === "admin") return allPages;
  const assigned = extractAllowedPages(s.permissions);
  if (assigned.length === 0) return allPages;
  const allowedLower = new Set(assigned.map((p) => p.toLowerCase()));
  const filtered = allPages.filter((p) => allowedLower.has(p.toLowerCase()));
  return filtered.length > 0 ? filtered : assigned;
}

export function canViewAllOrders(s: Session | null): boolean {
  if (!s) return false;
  const role = s.role.toLowerCase();
  if (role === "admin" || role === "employee") return true;
  return s.permissions.includes("view-all-orders");
}

export function getDefaultLandingRoute(s: Session | null): string {
  if (!s) return "/login";
  if (canAccess(s, "dashboard")) return "/";
  if (s.role.toLowerCase() === "moderator" && canAccess(s, "sales")) return "/moderator-orders";
  const order: [string, string][] = [
    ["sales", "/sales"],
    ["inventory", "/inventory"],
    ["expenses", "/expenses"],
    ["purchases", "/purchases"],
    ["production-log", "/production"],
    ["production-summary", "/production/daily-sewing"],
    ["production", "/p-demand"],
    ["suppliers", "/suppliers"],
    ["ledger", "/ledger"],
    ["users", "/users"],
    ["settings", "/settings"],
    ["profile", "/profile"],
  ];
  for (const [mod, href] of order) {
    if (canAccess(s, mod)) return href;
  }
  return "/profile";
}

export async function createSession(s: Session) {
  const token = await new SignJWT({ ...s })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("7d")
    .sign(key());
  const h = await headers();
  const isHttps = h.get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttps,
    path: "/",
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function getSession(): Promise<Session | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    const role = String(payload.role ?? "staff");
    const permissions = Array.isArray(payload.permissions)
      ? payload.permissions.map(String)
      : resolvePermissions(role, null);
    return { uid: Number(payload.uid), name: String(payload.name), role, permissions };
  } catch {
    return null;
  }
}

export async function destroySession() {
  (await cookies()).delete(COOKIE);
}

export async function requireSession(): Promise<Session> {
  const s = await getSession();
  if (!s) throw new Error("Not authenticated");
  return s;
}

export const SESSION_COOKIE = COOKIE;
