# Asteera ERP (Next.js + PostgreSQL)

Web rewrite of the Google Apps Script ERP in `../` (Inventory, Order and Production management).
Google Sheets is replaced by a PostgreSQL database. Production runs on **Coolify** from the `Dockerfile` in this folder.

## Stack
Next.js 15 (App Router, server actions) · React 19 · Drizzle ORM + `postgres` driver · bcrypt passwords · signed HttpOnly session cookies (`jose`).

## Modules
| Area | Pages |
|---|---|
| Orders | Sales / Orders, POS new order, Moderator Orders, Website Orders, Order Sheet (`sheet-edit`), P. Demand, bulk invoice print |
| Courier | Dispatch (Pathao / Steadfast), Returns & warehouse receive, Issues, payment CSV, courier webhook |
| Inventory & buying | Inventory, Suppliers, Purchase orders, Fabrics / Fabric stock, Product check |
| Production | Production batches, daily sewing, fabric need, supplier ledger |
| Money | Expenses, Cash flow, Wholesale + wholesale ledger, Reports (profit & loss, break-even, business analysis) |
| Marketing | SMS, templates, automation, campaigns |
| Admin | Dashboard, Users & permissions, Settings (brands/pages, logos, integrations), Tasks, Profile |

## Environment variables
Copy `.env.example` to `.env` for local work; in Coolify set the same keys in the app's **Environment Variables**.
The important ones:

| Variable | Notes |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string. **Required.** |
| `AUTH_SECRET` | **Required in production** (`openssl rand -hex 32`). Without it a dev secret is used. |
| `DEFAULT_ADMIN_PASSWORD` | Password for the admin seeded by `pg:setup`. Defaults to `12345678` if unset, so always set it. |
| `BRAND_NAME`, `STEADFAST_*`, `PATHAO_*`, `SMS_*` | Brand and courier / SMS credentials. |
| `WEBSITE_API_KEY`, `PATHAO_WEBHOOK_SECRET` | Optional protection for `/api/orders/website` and `/api/webhooks/courier`. |

## Local development
1. Start PostgreSQL, e.g. `docker run -d --name asteera-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=asteera postgres:16`
2. `cp .env.example .env` and set `DATABASE_URL`, `AUTH_SECRET`, `DEFAULT_ADMIN_PASSWORD`.
3. `npm install`
4. `npm run pg:setup` - creates the tables (safe to re-run), the default brands and products, and the admin user.
5. `npm run dev` (http://localhost:3000). Use `npm run typecheck` before committing.

To create an additional admin: `npm run create-admin -- "Your Name" you@example.com 'a-long-password'` (password of 10+ characters).

## Deploy on Coolify
1. In Coolify create a **PostgreSQL** database resource and copy its internal connection URL.
2. Create an **Application** from this GitHub repository (branch `main`):
   - Build pack: **Dockerfile**
   - Base directory: `/asteera-erp`
   - Port: `3000`
   - Domain: your ERP domain (Coolify issues HTTPS automatically)
3. Add the environment variables above (at least `DATABASE_URL`, `AUTH_SECRET`, `DEFAULT_ADMIN_PASSWORD`).
4. Deploy. First time only, open the application's **Terminal** in Coolify and run `npm run pg:setup`
   (it is idempotent, so re-running it after schema changes is safe). Then sign in as the seeded admin and change the password.
5. After that, every push to `main` redeploys (enable "Auto Deploy" / the GitHub webhook in Coolify if it is off).

Database changes: the PostgreSQL schema lives in `scripts/pg-setup.mjs` (`CREATE TABLE IF NOT EXISTS ...`) and in `src/db/schema.ts`.
Keep both in sync and re-run `npm run pg:setup` after deploying a schema change.

Back up the Coolify PostgreSQL resource (Coolify's scheduled backups to S3-compatible storage, or `pg_dump`).

## Legacy
- `drizzle/*.sql`, `scripts/cpanel-setup.mjs`, `scripts/cpanel-restart.mjs`, `server.js` and `../.cpanel.yml` are from the old cPanel / MySQL deployment and are not used by Coolify.
- `../.github/workflows/deploy.yml` (cPanel FTPS) no longer runs on push; it can only be started manually.

## Security notes
- Secrets are read from environment variables only; none are committed. Rotate the SMS key that was hard-coded in the old `gsorders.gs`.
- Passwords are bcrypt-hashed; sessions are signed HttpOnly cookies (7 days).
- Do not leave the default admin password in place, and do not run production without `AUTH_SECRET`.
