"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, asc, eq, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireSession } from "@/lib/auth";
import { num, str } from "@/lib/util";

export async function receiveWholesalePayment(f: FormData) {
  await requireSession();
  const customerName = str(f, "customerName");
  const phone = str(f, "phone");
  const amount = num(f, "amount");
  if (!customerName || amount <= 0) {
    redirect("/wholesale-ledger?error=Select+buyer+and+enter+valid+payment+amount");
  }

  const orders = await db
    .select()
    .from(schema.orders)
    .where(
      and(
        eq(schema.orders.pageName, "Wholesale"),
        eq(schema.orders.customerName, customerName),
        eq(schema.orders.phone, phone),
        ne(schema.orders.status, "Cancelled"),
      ),
    )
    .orderBy(asc(schema.orders.date), asc(schema.orders.id));

  let remaining = amount;
  await db.transaction(async (tx) => {
    for (const o of orders) {
      if (remaining <= 0) break;
      const due = Math.max(0, o.total - o.paid);
      if (due <= 0) continue;
      const apply = Math.min(due, remaining);
      const nextPaid = o.paid + apply;
      await tx.update(schema.orders).set({
        paid: nextPaid,
        paymentMode: nextPaid >= o.total ? "Paid" : o.paymentMode,
      }).where(eq(schema.orders.id, o.id));
      remaining -= apply;
    }
  });

  revalidatePath("/wholesale-ledger");
  revalidatePath("/wholesale");
  revalidatePath("/sales");
  revalidatePath("/reports/profit-loss");
  redirect(`/wholesale-ledger?buyer=${encodeURIComponent(customerName)}&phone=${encodeURIComponent(phone)}&ok=${encodeURIComponent(`Received ৳${amount}`)}`);
}
