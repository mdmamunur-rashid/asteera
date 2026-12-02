import Link from "next/link";
import { asc, desc } from "drizzle-orm";
import { db, schema } from "@/db";
import { fmt, today } from "@/lib/util";
import { createCashAccount, recordDepositWithdraw, recordTransfer, toggleAccountStatus } from "./actions";

export const dynamic = "force-dynamic";

export default async function CashFlowPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; error?: string }>;
}) {
  const { tab: rawTab, ok, error } = await searchParams;
  const tab = ["accounts", "history", "deposit", "withdraw", "transfer"].includes(rawTab ?? "") ? rawTab! : "accounts";
  const now = today();

  const [accounts, txs] = await Promise.all([
    db.select().from(schema.cashAccounts).orderBy(asc(schema.cashAccounts.name)),
    db.select().from(schema.cashTransactions).orderBy(desc(schema.cashTransactions.date), desc(schema.cashTransactions.id)).limit(300),
  ]);

  const accMap = new Map(accounts.map((a) => [a.id, a.name]));
  const totalBalance = accounts.reduce((s, a) => s + Number(a.balance || 0), 0);
  const todayDeposits = txs.filter((t) => t.date === now && (t.type === "Deposit" || t.type === "Courier Settlement")).reduce((s, t) => s + Number(t.amount || 0), 0);
  const todayWithdraws = txs.filter((t) => t.date === now && t.type === "Withdraw").reduce((s, t) => s + Number(t.amount || 0), 0);
  const todayTransfers = txs.filter((t) => t.date === now && t.type === "Transfer").reduce((s, t) => s + Number(t.amount || 0), 0);

  return (
    <>
      <h2>Cash Flow &amp; Account Management</h2>
      {error && <div className="err">{error}</div>}
      {ok && <div className="card" style={{ background: "#d1fae5", color: "#065f46" }}>{ok}</div>}

      <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", marginBottom: 14 }}>
        <div className="stat c-teal"><b>৳ {fmt(totalBalance)}</b><span>Total Balance</span></div>
        <div className="stat c-green"><b>৳ {fmt(todayDeposits)}</b><span>Today&apos;s Deposits</span></div>
        <div className="stat c-rose"><b>৳ {fmt(todayWithdraws)}</b><span>Today&apos;s Withdrawals</span></div>
        <div className="stat c-indigo"><b>{accounts.length}</b><span>Total Accounts</span></div>
        <div className="stat c-amber"><b>৳ {fmt(todayTransfers)}</b><span>Today&apos;s Transfers</span></div>
      </div>

      <div className="tabs">
        <Link href="/cash-flow?tab=accounts" className={`tab ${tab === "accounts" ? "active" : ""}`}>Accounts ({accounts.length})</Link>
        <Link href="/cash-flow?tab=history" className={`tab ${tab === "history" ? "active" : ""}`}>History &amp; Activity Log</Link>
        <Link href="/cash-flow?tab=deposit" className={`tab ${tab === "deposit" ? "active" : ""}`}>New Deposit</Link>
        <Link href="/cash-flow?tab=withdraw" className={`tab ${tab === "withdraw" ? "active" : ""}`}>New Withdraw</Link>
        <Link href="/cash-flow?tab=transfer" className={`tab ${tab === "transfer" ? "active" : ""}`}>Transfer</Link>
      </div>

      {tab === "accounts" && (
        <>
          <details className="card">
            <summary><b>+ New Account (Bank / bKash / Nagad / Cash)</b></summary>
            <form action={createCashAccount} className="form" style={{ marginTop: 12 }}>
              <label>Account Name<input name="name" required placeholder="e.g. Brac Bank, bKash, Pocket" /></label>
              <label>
                Type
                <select name="accountType">
                  <option>Banking</option>
                  <option>Merchant Account</option>
                  <option>Cash</option>
                  <option>Other</option>
                </select>
              </label>
              <label>Description<input name="description" placeholder="Account number / note" /></label>
              <label>Opening Balance<input type="number" step="any" name="balance" defaultValue={0} /></label>
              <button className="btn">Create Account</button>
            </form>
          </details>

          <div className="card">
            <table>
              <thead><tr><th>Name</th><th>Type</th><th>Description</th><th>Balance</th><th>Status</th><th /></tr></thead>
              <tbody>
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td><b>{a.name}</b></td>
                    <td><span className="badge info">{a.accountType}</span></td>
                    <td>{a.description || "—"}</td>
                    <td><b>৳ {fmt(a.balance)}</b></td>
                    <td>
                      <form action={toggleAccountStatus} style={{ margin: 0 }}>
                        <input type="hidden" name="id" value={a.id} />
                        <input type="hidden" name="nextStatus" value={a.status === "Active" ? "Inactive" : "Active"} />
                        <button className={`badge ${a.status === "Active" ? "ok" : "bad"}`} style={{ border: "none", cursor: "pointer" }}>
                          {a.status}
                        </button>
                      </form>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <Link href={`/cash-flow?tab=deposit`} className="link" style={{ marginRight: 10 }}>Deposit</Link>
                      <Link href={`/cash-flow?tab=withdraw`} className="link">Withdraw</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {accounts.length === 0 && <p style={{ color: "var(--muted)" }}>No accounts created yet. Click &quot;+ New Account&quot; above.</p>}
          </div>
        </>
      )}

      {(tab === "deposit" || tab === "withdraw") && (
        <div className="card">
          <h3>{tab === "deposit" ? "New Deposit" : "New Withdraw"}</h3>
          <form action={recordDepositWithdraw} className="form">
            <input type="hidden" name="type" value={tab === "deposit" ? "Deposit" : "Withdraw"} />
            <label>Date<input type="date" name="date" defaultValue={now} /></label>
            <label>
              Account
              <select name="accountId" required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} (৳ {fmt(a.balance)})</option>)}
              </select>
            </label>
            <label>Amount<input type="number" step="any" min="0.01" name="amount" required /></label>
            <label>Reference<input name="reference" placeholder="e.g. Sales deposit, Rent payment" /></label>
            <label>Note<input name="note" /></label>
            <button className="btn">{tab === "deposit" ? "Record Deposit" : "Record Withdraw"}</button>
          </form>
        </div>
      )}

      {tab === "transfer" && (
        <div className="card">
          <h3>Transfer Between Accounts</h3>
          <form action={recordTransfer} className="form">
            <label>Date<input type="date" name="date" defaultValue={now} /></label>
            <label>
              From Account
              <select name="fromAccountId" required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} (৳ {fmt(a.balance)})</option>)}
              </select>
            </label>
            <label>
              To Account
              <select name="toAccountId" required>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name} (৳ {fmt(a.balance)})</option>)}
              </select>
            </label>
            <label>Amount<input type="number" step="any" min="0.01" name="amount" required /></label>
            <label>Reference<input name="reference" /></label>
            <label>Note<input name="note" /></label>
            <button className="btn">Transfer Funds</button>
          </form>
        </div>
      )}

      {tab === "history" && (
        <div className="card">
          <table>
            <thead><tr><th>Date</th><th>Type</th><th>Account</th><th>To Account</th><th>Amount</th><th>Reference</th><th>Note</th><th>By</th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td>{t.date}</td>
                  <td><span className={`badge ${t.type === "Withdraw" ? "bad" : t.type === "Transfer" ? "info" : "ok"}`}>{t.type}</span></td>
                  <td><b>{accMap.get(t.accountId) ?? `#${t.accountId}`}</b></td>
                  <td>{t.toAccountId ? (accMap.get(t.toAccountId) ?? `#${t.toAccountId}`) : "—"}</td>
                  <td><b>৳ {fmt(t.amount)}</b></td>
                  <td>{t.reference || "—"}</td>
                  <td><small>{t.note}</small></td>
                  <td><small>{t.createdBy}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
          {txs.length === 0 && <p style={{ color: "var(--muted)" }}>No transactions yet.</p>}
        </div>
      )}
    </>
  );
}
