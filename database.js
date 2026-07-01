const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const path = require("node:path");

const dataDir = path.join(__dirname, "data");
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, "platform.sqlite"));

db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  PRAGMA busy_timeout = 5000;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    country TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    status TEXT NOT NULL DEFAULT 'active'
      CHECK(status IN ('active','suspended','closed')),
    email_verified_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    ip_address TEXT,
    user_agent TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS wallets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    currency TEXT NOT NULL DEFAULT 'USD',
    available_cents INTEGER NOT NULL DEFAULT 0 CHECK(available_cents >= 0),
    pending_cents INTEGER NOT NULL DEFAULT 0 CHECK(pending_cents >= 0),
    version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS wallet_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    wallet_id INTEGER NOT NULL REFERENCES wallets(id) ON DELETE RESTRICT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    type TEXT NOT NULL CHECK(type IN ('deposit','withdrawal','investment','refund','adjustment')),
    direction TEXT NOT NULL CHECK(direction IN ('credit','debit')),
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    fee_cents INTEGER NOT NULL DEFAULT 0 CHECK(fee_cents >= 0),
    currency TEXT NOT NULL,
    method TEXT,
    reference TEXT,
    status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending','processing','confirmed','rejected','cancelled')),
    metadata_json TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS investment_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    nav_cents INTEGER NOT NULL CHECK(nav_cents > 0),
    minimum_cents INTEGER NOT NULL CHECK(minimum_cents > 0),
    projected_return_bps INTEGER NOT NULL DEFAULT 0,
    management_fee_bps INTEGER NOT NULL DEFAULT 0,
    risk_level TEXT NOT NULL CHECK(risk_level IN ('Low','Medium','High')),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
    description TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS investment_orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    public_id TEXT NOT NULL UNIQUE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    plan_id INTEGER NOT NULL REFERENCES investment_plans(id) ON DELETE RESTRICT,
    amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
    fee_cents INTEGER NOT NULL DEFAULT 0,
    units_micros INTEGER NOT NULL CHECK(units_micros > 0),
    status TEXT NOT NULL DEFAULT 'placed'
      CHECK(status IN ('placed','processing','approved','rejected','cancelled','completed')),
    wallet_transaction_id INTEGER REFERENCES wallet_transactions(id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS holdings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    plan_id INTEGER NOT NULL REFERENCES investment_plans(id) ON DELETE RESTRICT,
    units_micros INTEGER NOT NULL DEFAULT 0,
    cost_basis_cents INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(user_id, plan_id)
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_type TEXT NOT NULL,
    actor_id TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details_json TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
  CREATE INDEX IF NOT EXISTS idx_wallet_transactions_user ON wallet_transactions(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_investment_orders_user ON investment_orders(user_id, created_at DESC);
`);

const count = db.prepare("SELECT COUNT(*) AS count FROM investment_plans").get().count;
if (count === 0) {
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT INTO investment_plans
      (public_id,name,category,nav_cents,minimum_cents,projected_return_bps,management_fee_bps,risk_level,status,description,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
  `);
  const plans = [
    ["PLAN-TESLA-GROWTH","Tesla Growth Fund","Tesla-Focused",3550,10000,923,85,"High","active","Tesla-focused growth portfolio."],
    ["PLAN-SUSTAINABLE","Sustainable Energy ETF","ESG",1875,5000,480,65,"Medium","active","Diversified sustainable-energy exposure."],
    ["PLAN-GLOBAL-GROWTH","Global Growth Fund","Growth",1980,40000,640,75,"Medium","active","Global growth companies and themes."]
  ];
  db.exec("BEGIN IMMEDIATE");
  try {
    for (const plan of plans) insert.run(...plan, now, now);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

module.exports = db;
