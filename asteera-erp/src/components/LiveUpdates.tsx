"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

const EVERY = 5000;

/** A box someone is typing in or choosing from: wait until they leave it before refreshing the screen. */
const busy = () => {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  if (el.isContentEditable || el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true;
  return el.tagName === "INPUT" && !["checkbox", "radio", "button", "submit"].includes((el as HTMLInputElement).type);
};

/** Shows other people's changes without a reload: refetches the current page's data when the database has changed. */
export default function LiveUpdates() {
  const router = useRouter();
  useEffect(() => {
    let seen = "";
    let stopped = false;
    const check = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await fetch("/api/live", { cache: "no-store" });
        if (!res.ok) return;
        const { version } = (await res.json()) as { version?: string };
        if (stopped || !version) return;
        if (!seen) seen = version;
        else if (version !== seen && !busy()) {
          seen = version;
          router.refresh();
        }
      } catch { /* offline or restarting: try again next time */ }
    };
    void check();
    const timer = setInterval(check, EVERY);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [router]);
  return null;
}
