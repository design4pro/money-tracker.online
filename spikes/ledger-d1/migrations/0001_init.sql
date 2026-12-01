-- Money is stored as TEXT decimal (arbitrary precision, handled with big.js in the app),
-- because SQLite INTEGER is 64-bit and cannot hold DECIMAL(36,18) values.
CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  initial_balance TEXT NOT NULL,
  current_balance TEXT NOT NULL,
  -- optimistic concurrency token: D1 has no interactive transactions
  version INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE transactions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  amount TEXT NOT NULL,            -- signed decimal, native currency
  is_planned INTEGER NOT NULL DEFAULT 0,
  deleted_at TEXT                  -- soft delete (trash)
);
CREATE INDEX idx_transactions_account ON transactions(account_id);
