"use server";
import { eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, str, today } from "@/lib/util";

export async function createCashAccount(f: FormData) {
  const s = await requireSession();
  const name = str(f, "name");
  if (!name) redirect("/cash-flow?error=Account+name+is+required");
  const opening = num(f, "balance");
  try {
    const [res] = await db.insert(schema.cashAccounts).values({
      name,
      accountType: str(f, "accountType") || "Banking",
      description: str(f, "description"),
      balance: opening,
      status: str(f, "status") === "Inactive" ? "Inactive" : "Active",
    }).returning({ id: schema.cashAccounts.id });
    if (opening > 0) {
      await db.insert(schema.cashTransactions).values({
        date: today(),
        type: "Deposit",
        accountId: res.id,
        amount: opening,
        reference: "Opening Balance",
        note: `Initial balance for ${name}`,
        createdBy: s.name,
      });
    }
  } catch {
    redirect(`/cash-flow?error=${encodeURIComponent(`Account "${name}" already exists`)}`);
  }
  revalidatePath("/cash-flow");
  redirect("/cash-flow?ok=Account+created");
}

export async function recordDepositWithdraw(f: FormData) {
  const s = await requireSession();
  const type = str(f, "type") === "Withdraw" ? "Withdraw" : "Deposit";
  const accountId = Number(f.get("accountId"));
  const amount = num(f, "amount");
  const date = str(f, "date") || today();
  if (!accountId || amount <= 0) redirect(`/cash-flow?tab=${type.toLowerCase()}&error=Select+account+and+positive+amount`);

  await db.transaction(async (tx) => {
    await tx.update(schema.cashAccounts).set({
      balance: type === "Deposit"
        ? sql`${schema.cashAccounts.balance} + ${amount}`
        : sql`${schema.cashAccounts.balance} - ${amount}`,
    }).where(eq(schema.cashAccounts.id, accountId));
    await tx.insert(schema.cashTransactions).values({
      date,
      type,
      accountId,
      amount,
      reference: str(f, "reference"),
      note: str(f, "note"),
      createdBy: s.name,
    });
  });

  revalidatePath("/cash-flow");
  redirect(`/cash-flow?tab=history&ok=${encodeURIComponent(`${type} of ৳ ${amount.toFixed(2)} recorded`)}`);
}

export async function recordTransfer(f: FormData) {
  const s = await requireSession();
  const fromId = Number(f.get("fromAccountId"));
  const toId = Number(f.get("toAccountId"));
  const amount = num(f, "amount");
  const date = str(f, "date") || today();
  if (!fromId || !toId || fromId === toId || amount <= 0) {
    redirect("/cash-flow?tab=transfer&error=Select+two+different+accounts+and+positive+amount");
  }

  await db.transaction(async (tx) => {
    await tx.update(schema.cashAccounts).set({
      balance: sql`${schema.cashAccounts.balance} - ${amount}`,
    }).where(eq(schema.cashAccounts.id, fromId));
    await tx.update(schema.cashAccounts).set({
      balance: sql`${schema.cashAccounts.balance} + ${amount}`,
    }).where(eq(schema.cashAccounts.id, toId));
    await tx.insert(schema.cashTransactions).values({
      date,
      type: "Transfer",
      accountId: fromId,
      toAccountId: toId,
      amount,
      reference: str(f, "reference"),
      note: str(f, "note"),
      createdBy: s.name,
    });
  });

  revalidatePath("/cash-flow");
  redirect(`/cash-flow?tab=history&ok=${encodeURIComponent(`Transferred ৳ ${amount.toFixed(2)}`)}`);
}

export async function toggleAccountStatus(f: FormData) {
  await requireSession();
  const id = Number(f.get("id"));
  const next = str(f, "nextStatus") === "Inactive" ? "Inactive" : "Active";
  if (id > 0) {
    await db.update(schema.cashAccounts).set({ status: next }).where(eq(schema.cashAccounts.id, id));
  }
  revalidatePath("/cash-flow");
}
