import { redirect } from "next/navigation";
import { asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { ALL_MODULES, MODULE_LABELS, canAccess, extractAllowedPages, requireSession, resolvePermissions } from "@/lib/auth";
import { getBrandings } from "@/lib/settings";
import { createUser, deleteUser, updateUserAccess } from "./actions";

export const dynamic = "force-dynamic";

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ error?: string; ok?: string }> }) {
  const [s, { error, ok }, brands] = await Promise.all([requireSession(), searchParams, getBrandings()]);
  if (!canAccess(s, "users")) redirect("/");

  const users = await db.select().from(schema.users).orderBy(asc(schema.users.id));
  const allPageNames = Array.from(new Set([...brands.map((b) => b.name), "Asteera", "Hayabin", "Aroni World"])).filter(
    (b) => b.toLowerCase() !== "website",
  );

  return (
    <>
      <h2>Users &amp; Role Control</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <details className="card">
        <summary style={{ cursor: "pointer" }}><b>+ Add User</b></summary>
        <form action={createUser} className="form" style={{ marginTop: 10 }}>
          <label>Name<input name="name" required /></label>
          <label>Email<input name="email" type="email" /></label>
          <label>Phone<input name="phone" /></label>
          <label>Password (4+ chars)<input name="password" type="password" minLength={4} required /></label>
          <label>Role
            <select name="role" defaultValue="employee">
              <option value="admin">Admin</option>
              <option value="employee">Employee</option>
              <option value="moderator">Moderator</option>
              <option value="user">User</option>
            </select>
          </label>
          <div style={{ gridColumn: "1 / -1" }}>
            <small style={{ color: "var(--muted)" }}>Module Permissions (leave unchecked to use role defaults):</small>
            <div className="toolbar" style={{ marginTop: 6 }}>
              {ALL_MODULES.map((m) => (
                <label key={m} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <input type="checkbox" name="perms" value={m} /> {MODULE_LABELS[m] ?? m}
                </label>
              ))}
            </div>
            <small style={{ color: "var(--muted)" }}>Allowed Pages / Brands (for Moderators — leave unchecked to allow all pages):</small>
            <div className="toolbar" style={{ marginTop: 4 }}>
              {allPageNames.map((p) => (
                <label key={p} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <input type="checkbox" name="allowedPages" value={p} /> <b>{p}</b>
                </label>
              ))}
              <label style={{ flexDirection: "row", alignItems: "center", gap: 4, marginLeft: 10, color: "var(--teal-dark)" }}>
                <input type="checkbox" name="viewAllOrders" value="1" /> <b>Can View All Orders</b>
              </label>
            </div>
          </div>
          <button className="btn">Create User</button>
        </form>
      </details>

      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {users.map((u) => {
          const perms = resolvePermissions(u.role, u.permissions);
          const assignedPages = extractAllowedPages(perms);
          const isSelf = u.id === s.uid;
          return (
            <div key={u.id} className="card" style={{ marginBottom: 0 }}>
              <form action={updateUserAccess} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <input type="hidden" name="id" value={u.id} />
                <div className="form" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))", gap: 8 }}>
                  <label>
                    Name {isSelf && <span className="badge info" style={{ marginLeft: 4 }}>You</span>}
                    <input name="name" defaultValue={u.name} required />
                  </label>
                  <label>
                    Email
                    <input name="email" type="email" defaultValue={u.email ?? ""} placeholder="email@domain.com" />
                  </label>
                  <label>
                    Phone
                    <input name="phone" defaultValue={u.phone ?? ""} placeholder="01XXXXXXXXX" />
                  </label>
                  <label>
                    Role
                    <select name="role" defaultValue={u.role}>
                      <option value="admin">Admin</option>
                      <option value="employee">Employee</option>
                      <option value="moderator">Moderator</option>
                      <option value="user">User</option>
                    </select>
                  </label>
                  <label>
                    Status
                    <select name="status" defaultValue={u.status}>
                      <option value="Active">Active</option>
                      <option value="Inactive">Inactive</option>
                    </select>
                  </label>
                  <label>
                    New Password
                    <input name="newPassword" type="password" placeholder="Leave blank to keep" />
                  </label>
                  <div style={{ display: "flex", gap: 6, alignItems: "flex-end" }}>
                    <button className="btn">Save Changes</button>
                  </div>
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, paddingTop: 4, borderTop: "1px solid var(--line)" }}>
                  {ALL_MODULES.map((m) => (
                    <label key={m} style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                      <input type="checkbox" name="perms" value={m} defaultChecked={perms.includes(m)} /> {MODULE_LABELS[m] ?? m}
                    </label>
                  ))}
                </div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10, fontSize: 12, alignItems: "center", paddingTop: 4, borderTop: "1px dashed var(--line)" }}>
                  <small style={{ color: "var(--teal-dark)", fontWeight: 700 }}>Allowed Pages:</small>
                  {allPageNames.map((p) => (
                    <label key={p} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                      <input
                        type="checkbox"
                        name="allowedPages"
                        value={p}
                        defaultChecked={assignedPages.some((ap) => ap.toLowerCase() === p.toLowerCase())}
                      />{" "}
                      <b>{p}</b>
                    </label>
                  ))}
                  {assignedPages.length === 0 && <small style={{ color: "var(--muted)" }}>(All pages)</small>}
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 4, marginLeft: 8, color: "var(--teal-dark)" }}>
                    <input
                      type="checkbox"
                      name="viewAllOrders"
                      value="1"
                      defaultChecked={u.role === "admin" || u.role === "employee" || perms.includes("view-all-orders")}
                    />{" "}
                    <b>Can View All Orders</b>
                  </label>
                </div>
              </form>
              {!isSelf && (
                <form action={deleteUser} style={{ marginTop: 6, textAlign: "right" }}>
                  <input type="hidden" name="id" value={u.id} />
                  <button className="link" type="submit">Delete user</button>
                </form>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
