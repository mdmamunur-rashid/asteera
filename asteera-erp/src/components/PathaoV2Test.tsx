"use client";
import { useState } from "react";
import { testPathaoV2 } from "@/app/(app)/settings/pathao-check";

/** Tests the page's saved v2 token and shows the result under its row. */
export default function PathaoV2Test({ page, saved }: { page: string; saved: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; lines: string[] } | null>(null);

  async function test() {
    setBusy(true);
    try { setResult(await testPathaoV2(page)); }
    catch (e) { setResult({ ok: false, lines: [e instanceof Error ? e.message : "Test failed"] }); }
    finally { setBusy(false); }
  }

  return (
    <>
      <button type="button" className="btn" disabled={busy || !saved} title={saved ? "Test the saved token" : "Save a token first"} onClick={() => void test()}>
        {busy ? "Testing…" : "Test"}
      </button>
      {result && (
        <div role="status" style={{ gridColumn: "1 / -1", fontSize: 13, color: result.ok ? "#166534" : "#b91c1c", wordBreak: "break-word" }}>
          {result.lines.map((l) => <div key={l}>{l}</div>)}
        </div>
      )}
    </>
  );
}
