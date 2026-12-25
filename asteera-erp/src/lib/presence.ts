/**
 * In-memory "who is online" tracker. Every signed-in browser pings /api/presence while its tab is visible;
 * a user counts as online if they pinged within ONLINE_WINDOW_MS. Lives in the server process (single
 * container), so it resets on restart and refills within a heartbeat.
 */
const ONLINE_WINDOW_MS = 45_000;

type Entry = { name: string; role: string; seen: number };
const g = globalThis as unknown as { __asteeraPresence?: Map<number, Entry> };
const store: Map<number, Entry> = (g.__asteeraPresence ??= new Map());

export function touchPresence(uid: number, name: string, role: string) {
  store.set(uid, { name, role, seen: Date.now() });
}

export function listOnline(): { count: number; users: { name: string; role: string }[] } {
  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  const users: { name: string; role: string }[] = [];
  for (const [uid, e] of store) {
    if (e.seen < cutoff) store.delete(uid);
    else users.push({ name: e.name, role: e.role });
  }
  users.sort((a, b) => a.name.localeCompare(b.name));
  return { count: users.length, users };
}
