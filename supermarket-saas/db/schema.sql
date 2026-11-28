-- =============================================================================
-- Supermarket SaaS — PostgreSQL 16 schema
-- =============================================================================
-- Conventions
--   * Every tenant-owned table has tenant_id + Row-Level Security (RLS).
--     The API sets `SET LOCAL app.tenant_id = '<uuid>'` per transaction; the
--     application DB role has NO BYPASSRLS, so a missing WHERE can never leak data.
--   * Money: BIGINT minor units (fils/cents). Quantity: BIGINT milli-units
--     (1 piece = 1000, 1.250 kg = 1250). Rates: INT basis points (15% = 1500).
--     Unit cost: NUMERIC(18,6) minor units per unit (averages need fractions).
--   * Ledgers (stock_movements, sales, payments, journal) are APPEND-ONLY.
--     Corrections are new rows (reversal / adjustment), never UPDATE/DELETE.
--   * IDs: UUIDv7 (time-ordered → index-friendly, can be generated offline).
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- fuzzy product search (Arabic + Latin)
CREATE EXTENSION IF NOT EXISTS citext;

CREATE OR REPLACE FUNCTION current_tenant() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;

-- ---------------------------------------------------------------------------
-- 1. Platform level (NOT tenant-scoped): plans, tenants, subscriptions
-- ---------------------------------------------------------------------------
CREATE TABLE plans (
  id             text PRIMARY KEY,                 -- 'starter' | 'pro' | 'enterprise'
  name           jsonb NOT NULL,                   -- {"ar": "...", "en": "..."}
  price_monthly  bigint NOT NULL,
  max_branches   int,                              -- NULL = unlimited
  max_users      int,
  max_products   int,
  max_devices    int,
  features       text[] NOT NULL DEFAULT '{}'      -- 'multi_branch','fifo','scheduled_reports','api'
);

CREATE TABLE tenants (
  id               uuid PRIMARY KEY,
  slug             citext UNIQUE NOT NULL,
  legal_name       text NOT NULL,
  tax_number       text,                           -- VAT registration (e.g. ZATCA / FTA)
  country          char(2) NOT NULL,
  currency         char(3) NOT NULL,
  currency_exponent smallint NOT NULL DEFAULT 2,   -- 3 for KWD/BHD/OMR/JOD/TND
  timezone         text NOT NULL DEFAULT 'Asia/Riyadh',
  default_locale   text NOT NULL DEFAULT 'ar',
  settings         jsonb NOT NULL DEFAULT '{}',    -- see docs/02 §settings
  -- settings keys: prices_include_tax, cost_method (FIFO|WAC), pick_order (FEFO|FIFO),
  --   losses_in_cogs, cash_increment, expiry_alert_days, allow_negative_stock,
  --   weighted_barcode_templates [{id, pattern}]
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('trial','active','past_due','suspended','cancelled')),
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subscriptions (
  id                uuid PRIMARY KEY,
  tenant_id         uuid NOT NULL REFERENCES tenants(id),
  plan_id           text NOT NULL REFERENCES plans(id),
  status            text NOT NULL CHECK (status IN ('trialing','active','past_due','cancelled')),
  current_period_start timestamptz NOT NULL,
  current_period_end   timestamptz NOT NULL,
  provider          text,                          -- stripe | moyasar | tap | paytabs
  provider_ref      text,
  created_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX one_live_subscription ON subscriptions(tenant_id) WHERE status IN ('trialing','active','past_due');

-- ---------------------------------------------------------------------------
-- 2. Organization: branches, locations, users, roles, devices
-- ---------------------------------------------------------------------------
CREATE TABLE branches (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  code        text NOT NULL,                       -- used in receipt numbers: RYD1-T02-000123
  name        jsonb NOT NULL,
  address     text,
  phone       text,
  is_active   boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, code)
);

-- a branch has ≥1 stock location (sales floor, back store); warehouses have no branch POS
CREATE TABLE locations (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  branch_id   uuid REFERENCES branches(id),
  name        jsonb NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('store','backroom','warehouse')),
  is_sellable boolean NOT NULL DEFAULT true
);

CREATE TABLE users (                               -- global identity (one login, many tenants)
  id            uuid PRIMARY KEY,
  email         citext UNIQUE,
  phone         text UNIQUE,
  full_name     text NOT NULL,
  password_hash text,
  locale        text NOT NULL DEFAULT 'ar',
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  key             text NOT NULL,                   -- owner | branch_manager | accountant | cashier | inventory_clerk | custom_*
  name            jsonb NOT NULL,
  is_system       boolean NOT NULL DEFAULT false,  -- owner role can't be edited/deleted
  max_discount_bps int NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, key)
);

CREATE TABLE role_permissions (
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  role_id     uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission  text NOT NULL,                       -- see packages/core/src/rbac.ts PERMISSIONS
  PRIMARY KEY (role_id, permission)
);

CREATE TABLE memberships (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  user_id     uuid NOT NULL REFERENCES users(id),
  role_id     uuid NOT NULL REFERENCES roles(id),
  branch_ids  uuid[],                              -- NULL = all branches
  pos_pin_hash text,                               -- quick cashier switch / manager override
  badge_code  text,                                -- scan-to-approve
  is_active   boolean NOT NULL DEFAULT true,
  UNIQUE (tenant_id, user_id)
);

CREATE TABLE devices (                             -- registered POS terminals
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  branch_id     uuid NOT NULL REFERENCES branches(id),
  code          text NOT NULL,                     -- T01, T02 …
  name          text,
  last_seq      bigint NOT NULL DEFAULT 0,         -- highest receipt seq seen from this device
  last_seen_at  timestamptz,
  hardware      jsonb NOT NULL DEFAULT '{}',       -- printer width (58/80), drawer, scale, scanner prefix
  revoked_at    timestamptz,
  UNIQUE (tenant_id, branch_id, code)
);

-- ---------------------------------------------------------------------------
-- 3. Catalog
-- ---------------------------------------------------------------------------
CREATE TABLE categories (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  parent_id  uuid REFERENCES categories(id),
  name       jsonb NOT NULL,
  sort       int NOT NULL DEFAULT 0
);

CREATE TABLE brands (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  name       text NOT NULL,
  UNIQUE (tenant_id, name)
);

CREATE TABLE tax_rates (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  name       jsonb NOT NULL,                       -- "VAT 15%", "Zero-rated", "Exempt"
  rate_bps   int NOT NULL CHECK (rate_bps >= 0),
  kind       text NOT NULL DEFAULT 'standard' CHECK (kind IN ('standard','zero','exempt'))
);

CREATE TABLE products (
  id              uuid PRIMARY KEY,
  tenant_id       uuid NOT NULL REFERENCES tenants(id),
  sku             text,
  name            jsonb NOT NULL,                  -- {"ar":"حليب كامل الدسم 1ل","en":"Full cream milk 1L"}
  search_text     text GENERATED ALWAYS AS (lower(coalesce(name->>'ar','') || ' ' || coalesce(name->>'en','') || ' ' || coalesce(sku,''))) STORED,
  category_id     uuid REFERENCES categories(id),
  brand_id        uuid REFERENCES brands(id),
  base_unit       text NOT NULL CHECK (base_unit IN ('piece','kg','g','l','ml')),
  sold_by_weight  boolean NOT NULL DEFAULT false,
  plu             text,                            -- scale item code embedded in weighted barcodes
  tax_rate_id     uuid REFERENCES tax_rates(id),
  sale_price      bigint NOT NULL,                 -- per base unit (per kg for weighed items)
  track_batches   boolean NOT NULL DEFAULT true,   -- expiry tracking
  shelf_life_days int,
  reorder_point   bigint,                          -- milli-units; low-stock alert threshold
  reorder_qty     bigint,
  is_active       boolean NOT NULL DEFAULT true,
  updated_at      timestamptz NOT NULL DEFAULT now(), -- drives offline catalog delta-sync
  UNIQUE (tenant_id, sku),
  UNIQUE (tenant_id, plu)
);
CREATE INDEX products_search_trgm ON products USING gin (search_text gin_trgm_ops);
CREATE INDEX products_delta ON products (tenant_id, updated_at);

-- packaging levels: a carton of 24 has its own barcode and (usually lower) unit price
CREATE TABLE product_packs (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  product_id    uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  name          jsonb NOT NULL,                    -- "كرتون 24"
  factor        bigint NOT NULL CHECK (factor > 0),-- base milli-units per pack (24 pcs = 24000)
  sale_price    bigint,                            -- NULL = factor × unit price
  is_purchase_default boolean NOT NULL DEFAULT false
);

-- many barcodes per product (manufacturer EAN, old EAN, carton ITF/EAN, internal)
CREATE TABLE product_barcodes (
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  barcode     text NOT NULL,                       -- normalized (UPC-A stored as 13-digit EAN)
  product_id  uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  pack_id     uuid REFERENCES product_packs(id) ON DELETE CASCADE,
  PRIMARY KEY (tenant_id, barcode)                 -- one barcode → exactly one product per tenant
);

CREATE TABLE price_history (                       -- audit + "price changed" shelf-label queue
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  product_id  uuid NOT NULL REFERENCES products(id),
  branch_id   uuid REFERENCES branches(id),        -- NULL = all branches
  old_price   bigint,
  new_price   bigint NOT NULL,
  changed_by  uuid REFERENCES users(id),
  changed_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE branch_prices (                       -- optional per-branch override
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  branch_id  uuid NOT NULL REFERENCES branches(id),
  product_id uuid NOT NULL REFERENCES products(id),
  sale_price bigint NOT NULL,
  PRIMARY KEY (branch_id, product_id)
);

-- ---------------------------------------------------------------------------
-- 4. Suppliers & purchasing
-- ---------------------------------------------------------------------------
CREATE TABLE suppliers (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  name          text NOT NULL,
  tax_number    text,
  phone         text,
  payment_terms_days int NOT NULL DEFAULT 0,
  opening_balance bigint NOT NULL DEFAULT 0,
  is_active     boolean NOT NULL DEFAULT true
);

CREATE TABLE purchase_invoices (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  supplier_id    uuid NOT NULL REFERENCES suppliers(id),
  location_id    uuid NOT NULL REFERENCES locations(id),
  supplier_ref   text,                             -- supplier's invoice number
  invoice_date   date NOT NULL,
  due_date       date,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','void')),
  subtotal       bigint NOT NULL DEFAULT 0,        -- ex-tax after line discounts
  extra_costs    bigint NOT NULL DEFAULT 0,        -- freight/customs → allocated into landed cost
  tax            bigint NOT NULL DEFAULT 0,        -- input VAT (recoverable → not in cost)
  total          bigint NOT NULL DEFAULT 0,
  posted_at      timestamptz,
  posted_by      uuid REFERENCES users(id),
  UNIQUE (tenant_id, supplier_id, supplier_ref)
);

CREATE TABLE purchase_invoice_lines (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  invoice_id    uuid NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id),
  pack_id       uuid REFERENCES product_packs(id),
  qty           bigint NOT NULL CHECK (qty > 0),   -- base milli-units
  bonus_qty     bigint NOT NULL DEFAULT 0,         -- free goods ("12+1") → lowers unit cost
  unit_price    numeric(18,6) NOT NULL,            -- supplier price per base unit, ex-tax
  discount      bigint NOT NULL DEFAULT 0,
  tax_rate_bps  int NOT NULL DEFAULT 0,
  landed_unit_cost numeric(18,6),                  -- computed at posting: (qty×price − disc + share of extra_costs) / (qty+bonus)
  batch_no      text,
  expiry_date   date
);

CREATE TABLE supplier_returns (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  supplier_id   uuid NOT NULL REFERENCES suppliers(id),
  location_id   uuid NOT NULL REFERENCES locations(id),
  purchase_invoice_id uuid REFERENCES purchase_invoices(id),
  return_date   date NOT NULL,
  reason        text,
  total         bigint NOT NULL,
  status        text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','void'))
);

CREATE TABLE supplier_return_lines (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  return_id   uuid NOT NULL REFERENCES supplier_returns(id) ON DELETE CASCADE,
  product_id  uuid NOT NULL REFERENCES products(id),
  batch_id    uuid,                                -- returning a specific (e.g. near-expiry) batch
  qty         bigint NOT NULL CHECK (qty > 0),
  unit_cost   numeric(18,6) NOT NULL               -- credited at the cost it came in at
);

CREATE TABLE supplier_payments (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  supplier_id  uuid NOT NULL REFERENCES suppliers(id),
  paid_at      date NOT NULL,
  amount       bigint NOT NULL CHECK (amount > 0),
  method       text NOT NULL CHECK (method IN ('cash','bank','cheque','offset')),
  reference    text,
  allocations  jsonb NOT NULL DEFAULT '[]'         -- [{purchase_invoice_id, amount}]
);

-- ---------------------------------------------------------------------------
-- 5. Inventory: batches (cost layers), immutable movement ledger, balances
-- ---------------------------------------------------------------------------
CREATE TABLE stock_batches (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  location_id  uuid NOT NULL REFERENCES locations(id),
  product_id   uuid NOT NULL REFERENCES products(id),
  batch_no     text,
  expiry_date  date,
  received_at  timestamptz NOT NULL,
  qty_received bigint NOT NULL,
  qty_remaining bigint NOT NULL CHECK (qty_remaining >= 0),
  value_remaining bigint NOT NULL DEFAULT 0,       -- FIFO layer value; 0 under WAC
  source_type  text NOT NULL,                      -- purchase | transfer_in | return | count_surplus | opening
  source_id    uuid
);
-- FEFO pick order + expiry dashboard
CREATE INDEX stock_batches_pick ON stock_batches (tenant_id, location_id, product_id, expiry_date NULLS LAST, received_at) WHERE qty_remaining > 0;
CREATE INDEX stock_batches_expiry ON stock_batches (tenant_id, expiry_date) WHERE qty_remaining > 0;

CREATE TABLE stock_movements (                     -- THE inventory ledger (append-only)
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  location_id  uuid NOT NULL REFERENCES locations(id),
  product_id   uuid NOT NULL REFERENCES products(id),
  batch_id     uuid REFERENCES stock_batches(id),  -- NULL = shortfall (negative stock)
  qty          bigint NOT NULL,                    -- + in, − out (milli-units)
  cost         bigint NOT NULL,                    -- + in, − out, at cost
  kind         text NOT NULL CHECK (kind IN (
                 'purchase','supplier_return','sale','sale_return',
                 'transfer_out','transfer_in','count_adjust',
                 'write_off','cost_true_up','opening')),
  reason       text,                               -- write_off: expired | damaged | theft | other
  source_type  text NOT NULL,
  source_id    uuid NOT NULL,
  occurred_at  timestamptz NOT NULL,
  created_by   uuid REFERENCES users(id)
);
CREATE INDEX stock_movements_report ON stock_movements (tenant_id, occurred_at, kind);
CREATE INDEX stock_movements_product ON stock_movements (tenant_id, product_id, location_id, occurred_at);

CREATE TABLE stock_balances (                      -- derived cache, maintained in the same txn
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  location_id  uuid NOT NULL REFERENCES locations(id),
  product_id   uuid NOT NULL REFERENCES products(id),
  qty_on_hand  bigint NOT NULL DEFAULT 0,          -- may be negative (sold before received)
  avg_cost     numeric(18,6) NOT NULL DEFAULT 0,   -- WAC
  last_cost    numeric(18,6) NOT NULL DEFAULT 0,
  shortfall_qty bigint NOT NULL DEFAULT 0,
  shortfall_cost numeric(18,6) NOT NULL DEFAULT 0, -- estimated unit cost of the shortfall
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, product_id)
);
CREATE INDEX stock_low ON stock_balances (tenant_id, location_id) WHERE qty_on_hand <= 0;

CREATE TABLE stock_transfers (
  id               uuid PRIMARY KEY,
  tenant_id        uuid NOT NULL REFERENCES tenants(id),
  from_location_id uuid NOT NULL REFERENCES locations(id),
  to_location_id   uuid NOT NULL REFERENCES locations(id),
  status           text NOT NULL CHECK (status IN ('draft','in_transit','received','cancelled')),
  sent_at          timestamptz,
  received_at      timestamptz,
  lines            jsonb NOT NULL,                 -- [{product_id, qty_sent, qty_received, batch_id}]
  CHECK (from_location_id <> to_location_id)
);
-- Transfers move cost, not profit: out at source cost, in at the SAME cost (batch + expiry preserved).
-- qty_sent − qty_received → write_off(reason='transit_loss') at the source.

CREATE TABLE stock_counts (                        -- stocktake sessions (full or cycle count)
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  location_id  uuid NOT NULL REFERENCES locations(id),
  scope        jsonb NOT NULL DEFAULT '{}',        -- {category_ids:[…]} for cycle counts
  status       text NOT NULL CHECK (status IN ('open','counting','review','posted','cancelled')),
  snapshot_at  timestamptz NOT NULL,               -- system qty frozen here; sales during count are netted
  posted_at    timestamptz,
  posted_by    uuid REFERENCES users(id)
);

CREATE TABLE stock_count_lines (
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  count_id      uuid NOT NULL REFERENCES stock_counts(id) ON DELETE CASCADE,
  product_id    uuid NOT NULL REFERENCES products(id),
  system_qty    bigint NOT NULL,
  counted_qty   bigint,
  sold_since_snapshot bigint NOT NULL DEFAULT 0,
  variance_qty  bigint GENERATED ALWAYS AS (coalesce(counted_qty,0) + sold_since_snapshot - system_qty) STORED,
  variance_cost bigint,                            -- filled at posting (at current cost)
  counted_by    uuid REFERENCES users(id),
  PRIMARY KEY (count_id, product_id)
);

-- ---------------------------------------------------------------------------
-- 6. Customers & sales (POS)
-- ---------------------------------------------------------------------------
CREATE TABLE customers (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  name          text NOT NULL,
  phone         text,
  tax_number    text,                              -- B2B e-invoice buyer
  credit_limit  bigint NOT NULL DEFAULT 0,
  balance       bigint NOT NULL DEFAULT 0,         -- derived from customer_ledger
  UNIQUE (tenant_id, phone)
);

CREATE TABLE cash_sessions (                       -- shift: open float → close with counted cash
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  device_id      uuid NOT NULL REFERENCES devices(id),
  cashier_id     uuid NOT NULL REFERENCES users(id),
  opened_at      timestamptz NOT NULL,
  opening_float  bigint NOT NULL,
  closed_at      timestamptz,
  expected_cash  bigint,                           -- float + cash sales − cash refunds − payouts
  counted_cash   bigint,
  variance       bigint GENERATED ALWAYS AS (counted_cash - expected_cash) STORED,
  denominations  jsonb                             -- {"500":2,"100":5,...}
);

CREATE TABLE sales (
  id             uuid PRIMARY KEY,                 -- = client op_id (UUIDv7, generated offline)
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  branch_id      uuid NOT NULL REFERENCES branches(id),
  location_id    uuid NOT NULL REFERENCES locations(id),
  device_id      uuid NOT NULL REFERENCES devices(id),
  cash_session_id uuid REFERENCES cash_sessions(id),
  receipt_no     text NOT NULL,                    -- RYD1-T02-000123 (per-device sequence)
  cashier_id     uuid NOT NULL REFERENCES users(id),
  customer_id    uuid REFERENCES customers(id),
  sold_at        timestamptz NOT NULL,             -- device clock (when the customer paid)
  synced_at      timestamptz NOT NULL DEFAULT now(),
  prices_include_tax boolean NOT NULL,
  gross_ex_tax   bigint NOT NULL,
  discount_ex_tax bigint NOT NULL,
  net_ex_tax     bigint NOT NULL,
  tax            bigint NOT NULL,
  rounding       bigint NOT NULL DEFAULT 0,
  total          bigint NOT NULL,
  cogs           bigint NOT NULL,                  -- Σ line cogs, written by the costing engine
  status         text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','voided')),
  flags          text[] NOT NULL DEFAULT '{}',     -- negative_stock | price_mismatch | offline | manager_override
  einvoice       jsonb,                            -- e-invoicing payload/QR/hash (ZATCA etc.)
  UNIQUE (tenant_id, receipt_no)
);
CREATE INDEX sales_report ON sales (tenant_id, sold_at);
CREATE INDEX sales_by_branch ON sales (tenant_id, branch_id, sold_at);

CREATE TABLE sale_lines (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  sale_id        uuid NOT NULL REFERENCES sales(id),
  line_no        int NOT NULL,
  product_id     uuid NOT NULL REFERENCES products(id),
  pack_id        uuid REFERENCES product_packs(id),
  category_id    uuid,                             -- snapshot: reports stay stable if product moves category
  name_snapshot  jsonb NOT NULL,
  scanned_code   text,
  qty            bigint NOT NULL,
  unit_price     bigint NOT NULL,
  price_overridden_by uuid REFERENCES users(id),
  tax_rate_bps   int NOT NULL,
  gross_ex_tax   bigint NOT NULL,
  discount_ex_tax bigint NOT NULL,
  net_ex_tax     bigint NOT NULL,
  tax            bigint NOT NULL,
  total          bigint NOT NULL,
  cogs           bigint NOT NULL,                  -- SNAPSHOT at sale → returns reverse exactly this
  UNIQUE (sale_id, line_no)
);
CREATE INDEX sale_lines_product ON sale_lines (tenant_id, product_id);

CREATE TABLE sale_payments (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  sale_id     uuid NOT NULL REFERENCES sales(id),
  method      text NOT NULL CHECK (method IN ('cash','card','wallet','credit','voucher')),
  amount      bigint NOT NULL,                     -- cash: amount applied (tendered − change)
  tendered    bigint,
  change      bigint,
  reference   text                                 -- card auth / wallet txn
);

CREATE TABLE held_sales (                          -- parked carts visible to other tills in the branch
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL REFERENCES tenants(id),
  branch_id   uuid NOT NULL REFERENCES branches(id),
  label       text,
  payload     jsonb NOT NULL,
  parked_by   uuid NOT NULL REFERENCES users(id),
  parked_at   timestamptz NOT NULL,
  resumed_at  timestamptz
);

CREATE TABLE sale_returns (
  id            uuid PRIMARY KEY,
  tenant_id     uuid NOT NULL REFERENCES tenants(id),
  original_sale_id uuid REFERENCES sales(id),      -- NULL = return without receipt (needs permission)
  branch_id     uuid NOT NULL REFERENCES branches(id),
  device_id     uuid NOT NULL REFERENCES devices(id),
  cashier_id    uuid NOT NULL REFERENCES users(id),
  approved_by   uuid REFERENCES users(id),
  returned_at   timestamptz NOT NULL,
  net_ex_tax    bigint NOT NULL,
  tax           bigint NOT NULL,
  total         bigint NOT NULL,
  refund_method text NOT NULL CHECK (refund_method IN ('cash','card','wallet','credit','voucher'))
);

CREATE TABLE sale_return_lines (
  id             uuid PRIMARY KEY,
  tenant_id      uuid NOT NULL REFERENCES tenants(id),
  return_id      uuid NOT NULL REFERENCES sale_returns(id),
  sale_line_id   uuid REFERENCES sale_lines(id),
  product_id     uuid NOT NULL REFERENCES products(id),
  category_id    uuid,
  qty            bigint NOT NULL CHECK (qty > 0),
  net_ex_tax     bigint NOT NULL,                  -- pro-rata of the ORIGINAL line incl. its discount
  tax            bigint NOT NULL,
  cogs           bigint NOT NULL,                  -- pro-rata of original sale_lines.cogs
  restocked      boolean NOT NULL,                 -- false → loss (return_damaged)
  reason         text
);

CREATE TABLE customer_ledger (                     -- آجل: credit sales, payments, refunds
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  customer_id  uuid NOT NULL REFERENCES customers(id),
  amount       bigint NOT NULL,                    -- + owes us, − paid/credited
  kind         text NOT NULL CHECK (kind IN ('credit_sale','payment','refund','adjustment')),
  source_id    uuid,
  occurred_at  timestamptz NOT NULL
);

-- ---------------------------------------------------------------------------
-- 7. Expenses
-- ---------------------------------------------------------------------------
CREATE TABLE expense_categories (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL REFERENCES tenants(id),
  key        text NOT NULL,                        -- rent | salaries | utilities | maintenance | marketing | bank_fees | other
  name       jsonb NOT NULL,
  UNIQUE (tenant_id, key)
);

CREATE TABLE expenses (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  branch_id    uuid REFERENCES branches(id),       -- NULL = head office → allocated by net sales
  category_id  uuid NOT NULL REFERENCES expense_categories(id),
  incurred_on  date NOT NULL,                      -- accrual date (the month it belongs to)
  amount       bigint NOT NULL CHECK (amount > 0), -- ex recoverable VAT
  tax          bigint NOT NULL DEFAULT 0,
  paid_from    text CHECK (paid_from IN ('cash_drawer','bank','petty_cash')),
  cash_session_id uuid REFERENCES cash_sessions(id),
  note         text,
  attachment_url text,
  created_by   uuid REFERENCES users(id)
);
CREATE INDEX expenses_report ON expenses (tenant_id, incurred_on);

-- ---------------------------------------------------------------------------
-- 8. Reporting, scheduling, sync, audit
-- ---------------------------------------------------------------------------
CREATE TABLE report_schedules (
  id           uuid PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  report       text NOT NULL,                      -- income_statement | profit_by_product | waste | …
  params       jsonb NOT NULL DEFAULT '{}',        -- {branch_id, period:'last_month', compare:'month'}
  cron         text NOT NULL,                      -- '0 7 1 * *' in tenant timezone
  format       text NOT NULL CHECK (format IN ('pdf','xlsx','csv')),
  recipients   text[] NOT NULL,
  locale       text NOT NULL DEFAULT 'ar',
  last_run_at  timestamptz,
  is_active    boolean NOT NULL DEFAULT true
);

CREATE TABLE period_closes (                       -- locked months: no back-dated postings
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  period       date NOT NULL,                      -- first day of month
  closed_by    uuid REFERENCES users(id),
  closed_at    timestamptz NOT NULL DEFAULT now(),
  snapshot     jsonb,                              -- frozen income statement
  PRIMARY KEY (tenant_id, period)
);

CREATE TABLE sync_receipts (                       -- idempotency for offline ops
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  op_id        uuid NOT NULL,
  device_id    uuid NOT NULL REFERENCES devices(id),
  op_type      text NOT NULL,
  result       jsonb,
  received_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, op_id)
);

CREATE TABLE audit_log (
  id           bigserial PRIMARY KEY,
  tenant_id    uuid NOT NULL REFERENCES tenants(id),
  actor_id     uuid REFERENCES users(id),
  approver_id  uuid REFERENCES users(id),          -- manager override
  action       text NOT NULL,                      -- pos.price_override, pos.void_line, product.price_change …
  entity       text NOT NULL,
  entity_id    uuid,
  before       jsonb,
  after        jsonb,
  device_id    uuid,
  at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_tenant_time ON audit_log (tenant_id, at DESC);

-- ---------------------------------------------------------------------------
-- 9. Row-Level Security — applied to EVERY tenant table
-- ---------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb USING (table_schema, table_name)
    WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND tb.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I
                     USING (tenant_id = current_tenant())
                     WITH CHECK (tenant_id = current_tenant())$p$, t);
  END LOOP;
END $$;

-- Append-only guard for ledgers
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only; post a reversal instead', TG_TABLE_NAME; END $$;
CREATE TRIGGER stock_movements_immutable BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER sale_lines_immutable      BEFORE UPDATE OR DELETE ON sale_lines      FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER sale_payments_immutable   BEFORE UPDATE OR DELETE ON sale_payments   FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER customer_ledger_immutable BEFORE UPDATE OR DELETE ON customer_ledger FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ---------------------------------------------------------------------------
-- 10. Reporting views → feed packages/core/src/profit.ts (Fact rows)
-- ---------------------------------------------------------------------------
CREATE VIEW v_profit_facts WITH (security_invoker = true) AS
  SELECT 'sale'::text AS kind, s.tenant_id, s.sold_at AS at, s.id AS sale_id, s.branch_id, s.cashier_id,
         l.product_id, l.category_id, l.qty, l.gross_ex_tax, l.discount_ex_tax, l.net_ex_tax, l.tax, l.cogs,
         NULL::boolean AS restocked, NULL::text AS reason, NULL::text AS expense_category, NULL::bigint AS amount
    FROM sales s JOIN sale_lines l ON l.sale_id = s.id
   WHERE s.status = 'completed'
UNION ALL
  SELECT 'return', r.tenant_id, r.returned_at, r.original_sale_id, r.branch_id, r.cashier_id,
         rl.product_id, rl.category_id, rl.qty, NULL, NULL, rl.net_ex_tax, rl.tax, rl.cogs,
         rl.restocked, rl.reason, NULL, NULL
    FROM sale_returns r JOIN sale_return_lines rl ON rl.return_id = r.id
UNION ALL
  SELECT CASE WHEN m.kind = 'cost_true_up' THEN 'cost_adjustment' ELSE 'loss' END,
         m.tenant_id, m.occurred_at, NULL, loc.branch_id, NULL,
         m.product_id, p.category_id, -m.qty, NULL, NULL, NULL, NULL, -m.cost,
         NULL, coalesce(m.reason, CASE WHEN m.kind = 'count_adjust' THEN 'count_variance' END), NULL, NULL
    FROM stock_movements m JOIN locations loc ON loc.id = m.location_id JOIN products p ON p.id = m.product_id
   WHERE m.kind IN ('write_off','count_adjust','cost_true_up')
UNION ALL
  SELECT 'expense', e.tenant_id, e.incurred_on::timestamptz, NULL, e.branch_id, NULL,
         NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, ec.key, e.amount
    FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id;

-- Daily pre-aggregate for dashboards (refresh incrementally every few minutes / on sync)
CREATE MATERIALIZED VIEW mv_daily_product_profit AS
  SELECT s.tenant_id, s.branch_id, (s.sold_at AT TIME ZONE 'UTC')::date AS day, l.product_id, l.category_id,
         sum(l.qty) AS qty, sum(l.net_ex_tax) AS net_sales, sum(l.cogs) AS cogs,
         sum(l.net_ex_tax - l.cogs) AS gross_profit, count(DISTINCT s.id) AS transactions
    FROM sales s JOIN sale_lines l ON l.sale_id = s.id
   WHERE s.status = 'completed'
   GROUP BY 1,2,3,4,5;
CREATE UNIQUE INDEX ON mv_daily_product_profit (tenant_id, branch_id, day, product_id);
-- NOTE: materialized views bypass RLS — only query them through tenant-filtered API functions.
