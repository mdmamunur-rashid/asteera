import { NextResponse, type NextRequest } from "next/server";
import { getSession } from "@/lib/auth";
import { setSetting } from "@/lib/settings";
import { cleanRules, COND_RULES_KEY } from "@/lib/cond-format";

export const dynamic = "force-dynamic";

/** POST { rules: CondRule[] } — replaces the shared conditional formatting rules. */
export async function POST(req: NextRequest) {
  if (!(await getSession())) return NextResponse.json({ ok: false }, { status: 401 });
  const b = (await req.json().catch(() => ({}))) as { rules?: unknown };
  await setSetting(COND_RULES_KEY, JSON.stringify(cleanRules(b.rules)));
  return NextResponse.json({ ok: true });
}
