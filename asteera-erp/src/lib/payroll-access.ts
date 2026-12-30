import { redirect } from "next/navigation";
import { canAccess, requireSession } from "./auth";

/** Salaries are open to admins and to users given the "payroll" permission. */
export async function requirePayroll() {
  const s = await requireSession();
  if (!canAccess(s, "payroll")) redirect("/profile");
  return s;
}
