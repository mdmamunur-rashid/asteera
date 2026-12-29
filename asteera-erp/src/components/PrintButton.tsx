"use client";
export default function PrintButton({ floating = false, label = "Print Invoice" }: { floating?: boolean; label?: string }) {
  return (
    <button type="button" className={floating ? "print-float" : "btn secondary noprint"} onClick={() => window.print()}>
      {label}
    </button>
  );
}
