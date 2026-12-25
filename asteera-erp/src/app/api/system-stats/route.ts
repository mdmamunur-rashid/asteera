import fs from "node:fs";
import os from "node:os";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { listOnline, touchPresence } from "@/lib/presence";

export const dynamic = "force-dynamic";

function readRamGiB(): { totalGb: number; usedGb: number; availGb: number; pct: number } {
  try {
    if (fs.existsSync("/proc/meminfo")) {
      const text = fs.readFileSync("/proc/meminfo", "utf8");
      const getKb = (key: string) => {
        const m = text.match(new RegExp(`^${key}:\\s+(\\d+)`, "m"));
        return m ? Number(m[1]) : 0;
      };
      const totalKb = getKb("MemTotal");
      const availKb = getKb("MemAvailable") || getKb("MemFree");
      if (totalKb > 0) {
        const totalGb = totalKb / 1024 / 1024;
        const availGb = availKb / 1024 / 1024;
        const usedGb = Math.max(0, totalGb - availGb);
        return {
          totalGb: Number(totalGb.toFixed(1)),
          usedGb: Number(usedGb.toFixed(1)),
          availGb: Number(availGb.toFixed(1)),
          pct: Math.round((usedGb / totalGb) * 100),
        };
      }
    }
  } catch {
    // fall back to Node os module
  }
  const totalGb = os.totalmem() / 1024 ** 3;
  const availGb = os.freemem() / 1024 ** 3;
  const usedGb = Math.max(0, totalGb - availGb);
  return {
    totalGb: Number(totalGb.toFixed(1)),
    usedGb: Number(usedGb.toFixed(1)),
    availGb: Number(availGb.toFixed(1)),
    pct: totalGb > 0 ? Math.round((usedGb / totalGb) * 100) : 0,
  };
}

function readDiskGiB(): { totalGb: number; usedGb: number; freeGb: number; pct: number } {
  try {
    const s = fs.statfsSync("/");
    const totalBytes = Number(s.blocks) * Number(s.bsize);
    const freeBytes = Number(s.bavail) * Number(s.bsize);
    const usedBytes = Math.max(0, totalBytes - freeBytes);
    const totalGb = totalBytes / 1024 ** 3;
    const freeGb = freeBytes / 1024 ** 3;
    const usedGb = usedBytes / 1024 ** 3;
    return {
      totalGb: Number(totalGb.toFixed(1)),
      usedGb: Number(usedGb.toFixed(1)),
      freeGb: Number(freeGb.toFixed(1)),
      pct: totalGb > 0 ? Math.round((usedGb / totalGb) * 100) : 0,
    };
  } catch {
    return { totalGb: 0, usedGb: 0, freeGb: 0, pct: 0 };
  }
}

export async function GET() {
  const session = await getSession();
  if (!session || session.role.toLowerCase() !== "admin") {
    return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  }
  const ram = readRamGiB();
  const disk = readDiskGiB();
  touchPresence(session.uid, session.name, session.role);
  const online = listOnline();
  return NextResponse.json(
    { ok: true, ram, disk, online },
    { headers: { "Cache-Control": "no-store" } },
  );
}
