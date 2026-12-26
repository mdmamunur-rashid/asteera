"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { ALL_MODULES, PERMS_VERSION, canAccess, requireSession, resolvePermissions } from "@/lib/auth";
import { str } from "@/lib/util";

async function requireAdmin() {
  const s = await requireSession();
  if (!canAccess(s, "users")) redirect("/?error=Access+denied");
  return s;
}

export async function createUser(f: FormData) {
  await requireAdmin();
  const name = str(f, "name"), email = str(f, "email") || null, phone = str(f, "phone") || null;
  const password = String(f.get("password") ?? "");
  const role = str(f, "role") || "employee";
  if (!name || (!email && !phone) || password.length < 4) {
    redirect("/users?error=Name,+email+or+phone,+and+4%2B+char+password+required");
  }
  const perms = f.getAll("perms").map(String).filter((p) => (ALL_MODULES as readonly string[]).includes(p));
  const pages = f.getAll("allowedPages").map((p) => String(p).trim()).filter(Boolean).map((p) => `page:${p}`);
  const viewAll = f.get("viewAllOrders") === "1" ? ["view-all-orders"] : [];
  const finalPerms = [...(perms.length > 0 ? perms : resolvePermissions(role, null)), ...pages, ...viewAll, PERMS_VERSION];

  try {
    await db.insert(schema.users).values({
      name, email, phone, role,
      status: "Active",
      permissions: JSON.stringify(finalPerms),
      passwordHash: await bcrypt.hash(password, 12),
    });
  } catch {
    redirect("/users?error=Email+or+phone+already+exists");
  }
  revalidatePath("/users");
  redirect("/users?ok=User+created");
}

export async function updateUserAccess(f: FormData) {
  const s = await requireAdmin();
  const id = Number(f.get("id"));
  const name = str(f, "name");
  const email = str(f, "email") || null;
  const phone = str(f, "phone") || null;
  const role = str(f, "role") || "employee";
  const status = str(f, "status") === "Inactive" ? "Inactive" : "Active";
  const perms = f.getAll("perms").map(String).filter((p) => (ALL_MODULES as readonly string[]).includes(p));
  const pages = f.getAll("allowedPages").map((p) => String(p).trim()).filter(Boolean).map((p) => `page:${p}`);
  const viewAll = f.get("viewAllOrders") === "1" ? ["view-all-orders"] : [];
  const finalPerms = [...(perms.length > 0 ? perms : resolvePermissions(role, null)), ...pages, ...viewAll, PERMS_VERSION];

  if (!id || !name || (!email && !phone)) {
    redirect("/users?error=Name+and+at+least+email+or+phone+are+required");
  }
  if (id === s.uid && status === "Inactive") redirect("/users?error=Cannot+deactivate+yourself");

  const newPass = String(f.get("newPassword") ?? "").trim();
  if (newPass.length > 0 && newPass.length < 4) {
    redirect("/users?error=New+password+must+be+at+least+4+characters");
  }

  try {
    await db.update(schema.users).set({
      name,
      email,
      phone,
      role,
      status,
      permissions: JSON.stringify(finalPerms),
      ...(newPass.length >= 4 ? { passwordHash: await bcrypt.hash(newPass, 12) } : {}),
    }).where(eq(schema.users.id, id));
  } catch {
    redirect("/users?error=Email+or+phone+already+used+by+another+account");
  }

  revalidatePath("/users");
  redirect("/users?ok=User+info+%26+access+updated");
}

export async function deleteUser(f: FormData) {
  const s = await requireAdmin();
  const id = Number(f.get("id"));
  if (!id) redirect("/users");
  if (id === s.uid) redirect("/users?error=Cannot+delete+your+own+account");
  await db.delete(schema.users).where(eq(schema.users.id, id));
  revalidatePath("/users");
  redirect("/users?ok=User+deleted");
}
