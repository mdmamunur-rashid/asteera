import {
  pgTable, serial, integer, varchar, text, doublePrecision, timestamp, date, uniqueIndex, index,
} from "drizzle-orm/pg-core";

const money = (name: string) => doublePrecision(name).notNull().default(0);
const qty = (name: string) => doublePrecision(name).notNull().default(0);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  email: varchar("email", { length: 160 }),
  phone: varchar("phone", { length: 30 }),
  passwordHash: varchar("password_hash", { length: 100 }).notNull(),
  role: varchar("role", { length: 20 }).notNull().default("staff"),
  photoUrl: varchar("photo_url", { length: 500 }).notNull().default(""),
  status: varchar("status", { length: 20 }).notNull().default("Active"),
  permissions: text("permissions"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("users_email_uq").on(t.email), uniqueIndex("users_phone_uq").on(t.phone)]);

export const brandings = pgTable("brandings", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  address: text("address"),
  logoUrl: varchar("logo_url", { length: 500 }).notNull().default(""),
  phone: varchar("phone", { length: 40 }).notNull().default(""),
  pathaoStoreId: varchar("pathao_store_id", { length: 60 }).notNull().default(""),
  pathaoClientId: varchar("pathao_client_id", { length: 120 }).notNull().default(""),
  pathaoClientSecret: varchar("pathao_client_secret", { length: 160 }).notNull().default(""),
  pathaoUsername: varchar("pathao_username", { length: 160 }).notNull().default(""),
  pathaoPassword: varchar("pathao_password", { length: 160 }).notNull().default(""),
  isDefault: integer("is_default").notNull().default(0),
}, (t) => [uniqueIndex("brandings_name_uq").on(t.name)]);

export const settings = pgTable("settings", {
  k: varchar("k", { length: 80 }).primaryKey(),
  v: text("v").notNull(),
});

export const orderReturns = pgTable("order_returns", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  invoiceNo: varchar("invoice_no", { length: 30 }).notNull(),
  returnType: varchar("return_type", { length: 20 }).notNull().default("Partial"),
  itemsJson: text("items_json").notNull(),
  returnCost: money("return_cost"),
  note: varchar("note", { length: 300 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("ret_order_idx").on(t.orderId)]);

export const items = pgTable("items", {
  id: serial("id").primaryKey(),
  sku: varchar("sku", { length: 60 }).notNull(),
  name: varchar("name", { length: 200 }).notNull(),
  size: varchar("size", { length: 30 }).notNull().default(""),
  type: varchar("type", { length: 80 }).notNull().default(""),
  category: varchar("category", { length: 80 }).notNull().default(""),
  purchasePrice: money("purchase_price"),
  salePrice: money("sale_price"),
  reorderLevel: integer("reorder_level").notNull().default(5),
  imageUrl: text("image_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("items_sku_uq").on(t.sku)]);

export const suppliers = pgTable("suppliers", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 40 }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  type: varchar("type", { length: 30 }).notNull().default("Other"),
  address: varchar("address", { length: 300 }).notNull().default(""),
  phone: varchar("phone", { length: 30 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("suppliers_code_uq").on(t.code)]);

export const purchaseOrders = pgTable("purchase_orders", {
  id: serial("id").primaryKey(),
  poNo: varchar("po_no", { length: 30 }).notNull(),
  date: date("date", { mode: "string" }).notNull(),
  supplierId: integer("supplier_id").notNull(),
  paid: money("paid"),
  note: varchar("note", { length: 300 }).notNull().default(""),
  printedAt: timestamp("printed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("po_no_uq").on(t.poNo), index("po_supplier_idx").on(t.supplierId)]);

export const purchaseLines = pgTable("purchase_lines", {
  id: serial("id").primaryKey(),
  poId: integer("po_id").notNull(),
  itemId: integer("item_id").notNull(),
  qty: qty("qty"),
  unitCost: money("unit_cost"),
}, (t) => [index("pl_po_idx").on(t.poId), index("pl_item_idx").on(t.itemId)]);

export const orders = pgTable("orders", {
  id: serial("id").primaryKey(),
  invoiceNo: varchar("invoice_no", { length: 30 }).notNull(),
  date: date("date", { mode: "string" }).notNull(),
  customerName: varchar("customer_name", { length: 160 }).notNull(),
  phone: varchar("phone", { length: 30 }).notNull().default(""),
  address: varchar("address", { length: 400 }).notNull().default(""),
  pageName: varchar("page_name", { length: 120 }).notNull().default(""),
  status: varchar("status", { length: 20 }).notNull().default("Billed"),
  paymentMode: varchar("payment_mode", { length: 20 }).notNull().default("COD"),
  deliveryCharge: money("delivery_charge"),
  discount: money("discount"),
  returnCost: money("return_cost"),
  total: money("total"),
  paid: money("paid"),
  courier: varchar("courier", { length: 30 }).notNull().default(""),
  trackingNo: varchar("tracking_no", { length: 80 }).notNull().default(""),
  note: varchar("note", { length: 400 }).notNull().default(""),
  queryNo: varchar("query_no", { length: 40 }).notNull().default(""),
  websiteOrderNo: varchar("website_order_no", { length: 60 }).notNull().default(""),
  initiateBy: varchar("initiate_by", { length: 80 }).notNull().default(""),
  productNameList: varchar("product_name_list", { length: 400 }).notNull().default(""),
  productSku: varchar("product_sku", { length: 160 }).notNull().default(""),
  productQty: varchar("product_qty", { length: 80 }).notNull().default(""),
  size: varchar("size", { length: 80 }).notNull().default(""),
  district: varchar("district", { length: 80 }).notNull().default(""),
  billDate: varchar("bill_date", { length: 20 }).notNull().default(""),
  courierPaid: money("courier_paid"),
  dupAccepted: integer("dup_accepted").notNull().default(0),
  callCount: integer("call_count").notNull().default(0),
  callStatus: varchar("call_status", { length: 30 }).notNull().default("Not Called"),
  printCount: integer("print_count").notNull().default(0),
  printedAt: timestamp("printed_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("orders_status_idx").on(t.status)]);

export const orderLines = pgTable("order_lines", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  itemId: integer("item_id").notNull(),
  qty: qty("qty"),
  price: money("price"),
}, (t) => [index("ol_order_idx").on(t.orderId), index("ol_item_idx").on(t.itemId)]);

export const expenses = pgTable("expenses", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  category: varchar("category", { length: 80 }).notNull(),
  purpose: varchar("purpose", { length: 300 }).notNull().default(""),
  amount: money("amount"),
  paymentStatus: varchar("payment_status", { length: 20 }).notNull().default("Paid"),
  paidBy: varchar("paid_by", { length: 80 }).notNull().default(""),
  notes: varchar("notes", { length: 300 }).notNull().default(""),
}, (t) => [index("exp_date_idx").on(t.date)]);

export const fabrics = pgTable("fabrics", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 160 }).notNull(),
  unit: varchar("unit", { length: 20 }).notNull().default("goj"),
}, (t) => [uniqueIndex("fabrics_name_uq").on(t.name)]);

export const fabricPurchases = pgTable("fabric_purchases", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  fabricId: integer("fabric_id").notNull(),
  supplierId: integer("supplier_id"),
  qty: qty("qty"),
  unitPrice: money("unit_price"),
  note: varchar("note", { length: 200 }).notNull().default(""),
}, (t) => [index("fp_fabric_idx").on(t.fabricId)]);

export const productionBatches = pgTable("production_batches", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  sku: varchar("sku", { length: 60 }).notNull(),
  itemName: varchar("item_name", { length: 200 }).notNull().default(""),
  fabricId: integer("fabric_id"),
  qty: qty("qty"),
  fabricPerUnit: qty("fabric_per_unit"),
  printSupplierId: integer("print_supplier_id"),
  printRate: money("print_rate"),
  printStatus: varchar("print_status", { length: 20 }).notNull().default("Not Started"),
  printReceivedQty: qty("print_received_qty"),
  printReceivedDate: date("print_received_date", { mode: "string" }),
  sewSupplierId: integer("sew_supplier_id"),
  sewUnitCost: money("sew_unit_cost"),
  sewStatus: varchar("sew_status", { length: 20 }).notNull().default("Not Started"),
  sewReceivedQty: qty("sew_received_qty"),
  sewReceivedDate: date("sew_received_date", { mode: "string" }),
}, (t) => [index("pb_sku_idx").on(t.sku)]);

export const ledgerEntries = pgTable("ledger_entries", {
  id: serial("id").primaryKey(),
  ref: varchar("ref", { length: 40 }).notNull(),
  date: date("date", { mode: "string" }).notNull(),
  dueDate: date("due_date", { mode: "string" }),
  supplierId: integer("supplier_id").notNull(),
  sku: varchar("sku", { length: 60 }).notNull().default(""),
  description: varchar("description", { length: 200 }).notNull().default(""),
  qty: qty("qty"),
  unitCost: money("unit_cost"),
  totalDue: money("total_due"),
  amountPaid: money("amount_paid"),
}, (t) => [uniqueIndex("ledger_ref_uq").on(t.ref), index("ledger_supplier_idx").on(t.supplierId)]);

export const campaigns = pgTable("campaigns", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  name: varchar("name", { length: 160 }).notNull(),
  brand: varchar("brand", { length: 80 }).notNull().default(""),
  spend: money("spend"),
  ordersCount: integer("orders_count").notNull().default(0),
  revenue: money("revenue"),
  notes: varchar("notes", { length: 300 }).notNull().default(""),
}, (t) => [index("camp_date_idx").on(t.date)]);

export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: varchar("title", { length: 200 }).notNull(),
  invoiceNo: varchar("invoice_no", { length: 40 }).notNull().default(""),
  customerName: varchar("customer_name", { length: 160 }).notNull().default(""),
  phone: varchar("phone", { length: 30 }).notNull().default(""),
  assignedTo: varchar("assigned_to", { length: 120 }).notNull().default(""),
  dueDate: date("due_date", { mode: "string" }).notNull(),
  priority: varchar("priority", { length: 20 }).notNull().default("Normal"),
  status: varchar("status", { length: 20 }).notNull().default("Pending"),
  notes: varchar("notes", { length: 400 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("tasks_status_idx").on(t.status)]);

export const cashAccounts = pgTable("cash_accounts", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  accountType: varchar("account_type", { length: 40 }).notNull().default("Banking"),
  description: varchar("description", { length: 200 }).notNull().default(""),
  balance: money("balance"),
  status: varchar("status", { length: 20 }).notNull().default("Active"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("cash_acc_name_uq").on(t.name)]);

export const cashTransactions = pgTable("cash_transactions", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  type: varchar("type", { length: 30 }).notNull(),
  accountId: integer("account_id").notNull(),
  toAccountId: integer("to_account_id"),
  amount: money("amount"),
  reference: varchar("reference", { length: 120 }).notNull().default(""),
  note: varchar("note", { length: 300 }).notNull().default(""),
  createdBy: varchar("created_by", { length: 80 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("cash_tx_date_idx").on(t.date), index("cash_tx_acc_idx").on(t.accountId)]);

export const messageTemplates = pgTable("message_templates", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  channel: varchar("channel", { length: 20 }).notNull().default("SMS"),
  body: text("body").notNull(),
  isActive: integer("is_active").notNull().default(1),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("msg_tpl_name_uq").on(t.name)]);

export const smsLogs = pgTable("sms_logs", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  templateName: varchar("template_name", { length: 120 }).notNull().default(""),
  recipientCount: integer("recipient_count").notNull().default(0),
  message: text("message").notNull(),
  status: varchar("status", { length: 40 }).notNull().default("Sent"),
  createdBy: varchar("created_by", { length: 80 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("sms_log_date_idx").on(t.date)]);

export const courierIssues = pgTable("courier_issues", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id").notNull(),
  invoiceNo: varchar("invoice_no", { length: 40 }).notNull().default(""),
  customerName: varchar("customer_name", { length: 160 }).notNull().default(""),
  phone: varchar("phone", { length: 30 }).notNull().default(""),
  issueType: varchar("issue_type", { length: 60 }).notNull().default("Other"),
  note: varchar("note", { length: 400 }).notNull().default(""),
  assignedTo: varchar("assigned_to", { length: 120 }).notNull().default(""),
  status: varchar("status", { length: 20 }).notNull().default("Open"),
  savedOrder: integer("saved_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at"),
}, (t) => [index("ci_status_idx").on(t.status), index("ci_order_idx").on(t.orderId)]);

export const skuProductionRefs = pgTable("sku_production_refs", {
  id: serial("id").primaryKey(),
  sku: varchar("sku", { length: 60 }).notNull(),
  fabricId: integer("fabric_id"),
  fabricPerUnit: qty("fabric_per_unit"),
  printRate: money("print_rate"),
  sewUnitCost: money("sew_unit_cost"),
  notes: varchar("notes", { length: 200 }).notNull().default(""),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("sku_prod_ref_uq").on(t.sku)]);

export const supplierPayments = pgTable("supplier_payments", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  supplierId: integer("supplier_id").notNull(),
  amount: money("amount"),
  method: varchar("method", { length: 40 }).notNull().default("Cash"),
  note: varchar("note", { length: 250 }).notNull().default(""),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("sup_pay_sup_idx").on(t.supplierId), index("sup_pay_date_idx").on(t.date)]);
