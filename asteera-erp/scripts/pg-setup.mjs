import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import postgres from "postgres";

const root = process.cwd();
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const sql = postgres(url, { max: 1, prepare: false });

const ddlStatements = [
  `CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(160),
    phone VARCHAR(30),
    password_hash VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'staff',
    photo_url VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'Active',
    permissions TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_email_uq ON users (email)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS users_phone_uq ON users (phone)`,

  `CREATE TABLE IF NOT EXISTS brandings (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    address TEXT,
    logo_url VARCHAR(500) NOT NULL DEFAULT '',
    phone VARCHAR(40) NOT NULL DEFAULT '',
    pathao_store_id VARCHAR(60) NOT NULL DEFAULT '',
    pathao_client_id VARCHAR(120) NOT NULL DEFAULT '',
    pathao_client_secret VARCHAR(160) NOT NULL DEFAULT '',
    pathao_username VARCHAR(160) NOT NULL DEFAULT '',
    pathao_password VARCHAR(160) NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS brandings_name_uq ON brandings (name)`,

  `CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(80) PRIMARY KEY,
    v TEXT NOT NULL
  )`,

  `CREATE TABLE IF NOT EXISTS order_returns (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL,
    invoice_no VARCHAR(30) NOT NULL,
    return_type VARCHAR(20) NOT NULL DEFAULT 'Partial',
    items_json TEXT NOT NULL,
    return_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    note VARCHAR(300) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS ret_order_idx ON order_returns (order_id)`,

  `CREATE TABLE IF NOT EXISTS items (
    id SERIAL PRIMARY KEY,
    sku VARCHAR(60) NOT NULL,
    name VARCHAR(200) NOT NULL,
    size VARCHAR(30) NOT NULL DEFAULT '',
    type VARCHAR(80) NOT NULL DEFAULT '',
    category VARCHAR(80) NOT NULL DEFAULT '',
    purchase_price DOUBLE PRECISION NOT NULL DEFAULT 0,
    sale_price DOUBLE PRECISION NOT NULL DEFAULT 0,
    reorder_level INTEGER NOT NULL DEFAULT 5,
    image_url TEXT,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS items_sku_uq ON items (sku)`,

  `CREATE TABLE IF NOT EXISTS suppliers (
    id SERIAL PRIMARY KEY,
    code VARCHAR(40) NOT NULL,
    name VARCHAR(160) NOT NULL,
    type VARCHAR(30) NOT NULL DEFAULT 'Other',
    address VARCHAR(300) NOT NULL DEFAULT '',
    phone VARCHAR(30) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS suppliers_code_uq ON suppliers (code)`,

  `CREATE TABLE IF NOT EXISTS purchase_orders (
    id SERIAL PRIMARY KEY,
    po_no VARCHAR(30) NOT NULL,
    date DATE NOT NULL,
    supplier_id INTEGER NOT NULL,
    paid DOUBLE PRECISION NOT NULL DEFAULT 0,
    note VARCHAR(300) NOT NULL DEFAULT '',
    printed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS po_no_uq ON purchase_orders (po_no)`,
  `CREATE INDEX IF NOT EXISTS po_supplier_idx ON purchase_orders (supplier_id)`,

  `CREATE TABLE IF NOT EXISTS purchase_lines (
    id SERIAL PRIMARY KEY,
    po_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS pl_po_idx ON purchase_lines (po_id)`,
  `CREATE INDEX IF NOT EXISTS pl_item_idx ON purchase_lines (item_id)`,

  `CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    invoice_no VARCHAR(30) NOT NULL,
    date DATE NOT NULL,
    customer_name VARCHAR(160) NOT NULL,
    phone VARCHAR(30) NOT NULL DEFAULT '',
    address VARCHAR(400) NOT NULL DEFAULT '',
    page_name VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'Billed',
    payment_mode VARCHAR(20) NOT NULL DEFAULT 'COD',
    delivery_charge DOUBLE PRECISION NOT NULL DEFAULT 0,
    discount DOUBLE PRECISION NOT NULL DEFAULT 0,
    return_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    total DOUBLE PRECISION NOT NULL DEFAULT 0,
    paid DOUBLE PRECISION NOT NULL DEFAULT 0,
    courier VARCHAR(30) NOT NULL DEFAULT '',
    tracking_no VARCHAR(80) NOT NULL DEFAULT '',
    note VARCHAR(400) NOT NULL DEFAULT '',
    query_no VARCHAR(40) NOT NULL DEFAULT '',
    website_order_no VARCHAR(60) NOT NULL DEFAULT '',
    initiate_by VARCHAR(80) NOT NULL DEFAULT '',
    product_name_list VARCHAR(400) NOT NULL DEFAULT '',
    product_sku VARCHAR(160) NOT NULL DEFAULT '',
    product_qty VARCHAR(80) NOT NULL DEFAULT '',
    size VARCHAR(80) NOT NULL DEFAULT '',
    district VARCHAR(80) NOT NULL DEFAULT '',
    bill_date VARCHAR(20) NOT NULL DEFAULT '',
    courier_paid DOUBLE PRECISION NOT NULL DEFAULT 0,
    dup_accepted INTEGER NOT NULL DEFAULT 0,
    call_count INTEGER NOT NULL DEFAULT 0,
    call_status VARCHAR(30) NOT NULL DEFAULT 'Not Called',
    print_count INTEGER NOT NULL DEFAULT 0,
    printed_at TIMESTAMP,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `ALTER TABLE orders ADD COLUMN IF NOT EXISTS print_count INTEGER NOT NULL DEFAULT 0`,
  `DROP INDEX IF EXISTS orders_invoice_uq`,
  `CREATE UNIQUE INDEX IF NOT EXISTS orders_invoice_uq ON orders (invoice_no) WHERE invoice_no <> ''`,
  `CREATE INDEX IF NOT EXISTS orders_status_idx ON orders (status)`,

  `CREATE TABLE IF NOT EXISTS order_lines (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL,
    item_id INTEGER NOT NULL,
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    price DOUBLE PRECISION NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS ol_order_idx ON order_lines (order_id)`,
  `CREATE INDEX IF NOT EXISTS ol_item_idx ON order_lines (item_id)`,

  `CREATE TABLE IF NOT EXISTS expenses (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    category VARCHAR(80) NOT NULL,
    purpose VARCHAR(300) NOT NULL DEFAULT '',
    amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    payment_status VARCHAR(20) NOT NULL DEFAULT 'Paid',
    paid_by VARCHAR(80) NOT NULL DEFAULT '',
    notes VARCHAR(300) NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS exp_date_idx ON expenses (date)`,

  `CREATE TABLE IF NOT EXISTS fabrics (
    id SERIAL PRIMARY KEY,
    name VARCHAR(160) NOT NULL,
    unit VARCHAR(20) NOT NULL DEFAULT 'goj'
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS fabrics_name_uq ON fabrics (name)`,

  `CREATE TABLE IF NOT EXISTS fabric_purchases (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    fabric_id INTEGER NOT NULL,
    supplier_id INTEGER,
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
    note VARCHAR(200) NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS fp_fabric_idx ON fabric_purchases (fabric_id)`,

  `CREATE TABLE IF NOT EXISTS production_batches (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    sku VARCHAR(60) NOT NULL,
    item_name VARCHAR(200) NOT NULL DEFAULT '',
    fabric_id INTEGER,
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    fabric_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
    print_supplier_id INTEGER,
    print_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
    print_status VARCHAR(20) NOT NULL DEFAULT 'Not Started',
    print_received_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    print_received_date DATE,
    sew_supplier_id INTEGER,
    sew_unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    sew_status VARCHAR(20) NOT NULL DEFAULT 'Not Started',
    sew_received_qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    sew_received_date DATE
  )`,
  `CREATE INDEX IF NOT EXISTS pb_sku_idx ON production_batches (sku)`,

  `CREATE TABLE IF NOT EXISTS ledger_entries (
    id SERIAL PRIMARY KEY,
    ref VARCHAR(40) NOT NULL,
    date DATE NOT NULL,
    due_date DATE,
    supplier_id INTEGER NOT NULL,
    sku VARCHAR(60) NOT NULL DEFAULT '',
    description VARCHAR(200) NOT NULL DEFAULT '',
    qty DOUBLE PRECISION NOT NULL DEFAULT 0,
    unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    total_due DOUBLE PRECISION NOT NULL DEFAULT 0,
    amount_paid DOUBLE PRECISION NOT NULL DEFAULT 0
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS ledger_ref_uq ON ledger_entries (ref)`,
  `CREATE INDEX IF NOT EXISTS ledger_supplier_idx ON ledger_entries (supplier_id)`,

  `CREATE TABLE IF NOT EXISTS campaigns (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    name VARCHAR(160) NOT NULL,
    brand VARCHAR(80) NOT NULL DEFAULT '',
    spend DOUBLE PRECISION NOT NULL DEFAULT 0,
    orders_count INTEGER NOT NULL DEFAULT 0,
    revenue DOUBLE PRECISION NOT NULL DEFAULT 0,
    notes VARCHAR(300) NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS camp_date_idx ON campaigns (date)`,

  `CREATE TABLE IF NOT EXISTS tasks (
    id SERIAL PRIMARY KEY,
    title VARCHAR(200) NOT NULL,
    invoice_no VARCHAR(40) NOT NULL DEFAULT '',
    customer_name VARCHAR(160) NOT NULL DEFAULT '',
    phone VARCHAR(30) NOT NULL DEFAULT '',
    assigned_to VARCHAR(120) NOT NULL DEFAULT '',
    due_date DATE NOT NULL,
    priority VARCHAR(20) NOT NULL DEFAULT 'Normal',
    status VARCHAR(20) NOT NULL DEFAULT 'Pending',
    notes VARCHAR(400) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS tasks_status_idx ON tasks (status)`,

  `CREATE TABLE IF NOT EXISTS cash_accounts (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    account_type VARCHAR(40) NOT NULL DEFAULT 'Banking',
    description VARCHAR(200) NOT NULL DEFAULT '',
    balance DOUBLE PRECISION NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'Active',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS cash_acc_name_uq ON cash_accounts (name)`,

  `CREATE TABLE IF NOT EXISTS cash_transactions (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    type VARCHAR(30) NOT NULL,
    account_id INTEGER NOT NULL,
    to_account_id INTEGER,
    amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    reference VARCHAR(120) NOT NULL DEFAULT '',
    note VARCHAR(300) NOT NULL DEFAULT '',
    created_by VARCHAR(80) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS cash_tx_date_idx ON cash_transactions (date)`,
  `CREATE INDEX IF NOT EXISTS cash_tx_acc_idx ON cash_transactions (account_id)`,

  `CREATE TABLE IF NOT EXISTS message_templates (
    id SERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    channel VARCHAR(20) NOT NULL DEFAULT 'SMS',
    body TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS msg_tpl_name_uq ON message_templates (name)`,

  `CREATE TABLE IF NOT EXISTS sms_logs (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    template_name VARCHAR(120) NOT NULL DEFAULT '',
    recipient_count INTEGER NOT NULL DEFAULT 0,
    message TEXT NOT NULL,
    status VARCHAR(40) NOT NULL DEFAULT 'Sent',
    created_by VARCHAR(80) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS sms_log_date_idx ON sms_logs (date)`,

  `CREATE TABLE IF NOT EXISTS courier_issues (
    id SERIAL PRIMARY KEY,
    order_id INTEGER NOT NULL,
    invoice_no VARCHAR(40) NOT NULL DEFAULT '',
    customer_name VARCHAR(160) NOT NULL DEFAULT '',
    phone VARCHAR(30) NOT NULL DEFAULT '',
    issue_type VARCHAR(60) NOT NULL DEFAULT 'Other',
    note VARCHAR(400) NOT NULL DEFAULT '',
    assigned_to VARCHAR(120) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'Open',
    saved_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS ci_status_idx ON courier_issues (status)`,
  `CREATE INDEX IF NOT EXISTS ci_order_idx ON courier_issues (order_id)`,

  `CREATE TABLE IF NOT EXISTS sku_production_refs (
    id SERIAL PRIMARY KEY,
    sku VARCHAR(60) NOT NULL,
    fabric_id INTEGER,
    fabric_per_unit DOUBLE PRECISION NOT NULL DEFAULT 0,
    print_rate DOUBLE PRECISION NOT NULL DEFAULT 0,
    sew_unit_cost DOUBLE PRECISION NOT NULL DEFAULT 0,
    notes VARCHAR(200) NOT NULL DEFAULT '',
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sku_prod_ref_uq ON sku_production_refs (sku)`,

  `CREATE TABLE IF NOT EXISTS supplier_payments (
    id SERIAL PRIMARY KEY,
    date DATE NOT NULL,
    supplier_id INTEGER NOT NULL,
    amount DOUBLE PRECISION NOT NULL DEFAULT 0,
    method VARCHAR(40) NOT NULL DEFAULT 'Cash',
    note VARCHAR(250) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS sup_pay_sup_idx ON supplier_payments (supplier_id)`,
  `CREATE INDEX IF NOT EXISTS sup_pay_date_idx ON supplier_payments (date)`,
];

try {
  for (const stmt of ddlStatements) {
    await sql.unsafe(stmt);
  }
  console.log(`PostgreSQL schema initialized (${ddlStatements.length} statements applied).`);

  // Seed default admin user if not present
  const adminPass = process.env.DEFAULT_ADMIN_PASSWORD || "12345678";
  const adminHash = await bcrypt.hash(adminPass, 10);
  await sql`
    INSERT INTO users (name, email, phone, password_hash, role, status)
    VALUES ('Admin', 'mamunur.rashid180@gmail.com', '01700000000', ${adminHash}, 'admin', 'Active')
    ON CONFLICT (email) DO NOTHING
  `;

  // Default standalone mode setting
  await sql`
    INSERT INTO settings (k, v) VALUES ('standalone_mode', 'true')
    ON CONFLICT (k) DO NOTHING
  `;

  // Default brandings (Asteera, Hayabin, Aroni World)
  const defaultBrands = [
    { name: "Asteera", pathaoStoreId: "135809", isDefault: 1 },
    { name: "Hayabin", pathaoStoreId: "135809", isDefault: 0 },
    { name: "Aroni World", pathaoStoreId: "473763", isDefault: 0 },
  ];
  for (const b of defaultBrands) {
    await sql`
      INSERT INTO brandings (name, pathao_store_id, is_default)
      VALUES (${b.name}, ${b.pathaoStoreId}, ${b.isDefault})
      ON CONFLICT (name) DO NOTHING
    `;
  }

  // Upsert products from scripts/sheet-products.json
  const prodPath = path.join(root, "scripts", "sheet-products.json");
  if (fs.existsSync(prodPath)) {
    const products = JSON.parse(fs.readFileSync(prodPath, "utf8"));
    let upserted = 0;
    for (const p of products) {
      if (!p.sku) continue;
      const price = Number(p.price) || 0;
      await sql`
        INSERT INTO items (sku, name, size, type, category, sale_price, image_url)
        VALUES (${p.sku}, ${p.name || p.sku}, ${p.size || ""}, ${p.page || ""}, ${p.page || ""}, ${price}, ${p.imageUrl || ""})
        ON CONFLICT (sku) DO UPDATE SET
          name = COALESCE(NULLIF(${p.name || ""}, ''), items.name),
          size = COALESCE(NULLIF(${p.size || ""}, ''), items.size),
          type = COALESCE(NULLIF(${p.page || ""}, ''), items.type),
          category = COALESCE(NULLIF(${p.page || ""}, ''), items.category),
          sale_price = CASE WHEN ${price} > 0 THEN ${price} ELSE items.sale_price END,
          image_url = COALESCE(NULLIF(${p.imageUrl || ""}, ''), items.image_url)
      `;
      upserted++;
    }
    console.log(`Upserted ${upserted} products from sheet-products.json.`);
  }
} finally {
  await sql.end();
}
