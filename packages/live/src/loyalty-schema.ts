/** A retained currency is scoped to one plugin, platform and broadcaster.
 * The public key never doubles as a global balance name. */
export const loyaltySchemaSql = [
  `CREATE TABLE IF NOT EXISTS loyalty_currencies (
    id INTEGER PRIMARY KEY,app TEXT NOT NULL,currency TEXT NOT NULL,platform TEXT NOT NULL,account TEXT NOT NULL,
    definition TEXT NOT NULL,attached INTEGER NOT NULL,enabled INTEGER NOT NULL,enrolled INTEGER NOT NULL DEFAULT 0,
    delivery_key TEXT,next_delivery INTEGER NOT NULL DEFAULT 0,
    bonus INTEGER,cooldown_ms INTEGER,live_only INTEGER,exclude_commands INTEGER,
    UNIQUE(app,currency,platform,account))`,
  `CREATE TABLE IF NOT EXISTS loyalty_rule_controls(
    owner INTEGER PRIMARY KEY REFERENCES loyalty_currencies(id) ON DELETE CASCADE,
    revision TEXT NOT NULL,chat INTEGER NOT NULL,watch INTEGER NOT NULL)`,
  "CREATE INDEX IF NOT EXISTS loyalty_channels ON loyalty_currencies(platform,account) WHERE attached=1",
  "CREATE UNIQUE INDEX IF NOT EXISTS loyalty_overlay ON loyalty_currencies(delivery_key) WHERE attached=1",
  `CREATE TABLE IF NOT EXISTS loyalty_periods (
    owner INTEGER NOT NULL REFERENCES loyalty_currencies(id),start INTEGER NOT NULL,stop INTEGER,minutes INTEGER NOT NULL,points INTEGER NOT NULL,
    PRIMARY KEY(owner,start)) WITHOUT ROWID`,
  "CREATE UNIQUE INDEX IF NOT EXISTS loyalty_open_period ON loyalty_periods(owner) WHERE stop IS NULL",
  `CREATE TABLE IF NOT EXISTS loyalty_wallets (
    owner INTEGER NOT NULL REFERENCES loyalty_currencies(id),viewer TEXT NOT NULL,
    delta INTEGER NOT NULL CHECK(typeof(delta)='integer' AND abs(delta)<=9007199254740991),last_credit INTEGER,
    PRIMARY KEY(owner,viewer)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS loyalty_receipts (
    id INTEGER PRIMARY KEY,owner INTEGER NOT NULL REFERENCES loyalty_currencies(id),viewer TEXT NOT NULL,
    tx TEXT NOT NULL,amount INTEGER NOT NULL,at INTEGER NOT NULL,status TEXT NOT NULL,balance INTEGER NOT NULL,
    name TEXT, origin TEXT, pending INTEGER NOT NULL DEFAULT 0, UNIQUE(owner,tx))`,
  "CREATE INDEX IF NOT EXISTS loyalty_purchases ON loyalty_receipts(owner,viewer,id)",
  "CREATE INDEX IF NOT EXISTS loyalty_pending ON loyalty_receipts(owner,id) WHERE pending=1",
];
