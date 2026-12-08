CREATE TABLE IF NOT EXISTS pools (
  pool_address TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  dex          TEXT NOT NULL,
  base_mint    TEXT NOT NULL,
  quote_mint   TEXT NOT NULL,
  created_at   TIMESTAMPTZ,
  first_seen   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS assessments (
  id           BIGSERIAL PRIMARY KEY,
  pool_address TEXT NOT NULL REFERENCES pools(pool_address),
  score        INTEGER NOT NULL,
  verdict      TEXT NOT NULL,
  -- fraction of rules that actually ran; a low score with low coverage is a
  -- gap in the data, not a clean pool
  coverage     REAL NOT NULL DEFAULT 0,
  assessed_at  TIMESTAMPTZ NOT NULL,
  UNIQUE (pool_address, assessed_at)
);
CREATE INDEX IF NOT EXISTS assessments_pool_time ON assessments (pool_address, assessed_at DESC);

-- One row per rule evaluation. The evidence column keeps the exact field and
-- value that produced the score, so any past brief can be re-explained.
CREATE TABLE IF NOT EXISTS findings (
  id            BIGSERIAL PRIMARY KEY,
  assessment_id BIGINT NOT NULL REFERENCES assessments(id) ON DELETE CASCADE,
  rule_id       TEXT NOT NULL,
  evaluated     BOOLEAN NOT NULL DEFAULT TRUE,
  triggered     BOOLEAN NOT NULL,
  score         INTEGER NOT NULL,
  severity      TEXT NOT NULL,
  test          TEXT NOT NULL,
  explanation   TEXT NOT NULL,
  evidence      JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS findings_assessment ON findings (assessment_id);

CREATE TABLE IF NOT EXISTS briefs (
  id         BIGSERIAL PRIMARY KEY,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  pool_count INTEGER NOT NULL,
  body       TEXT NOT NULL
);

-- ---------------------------------------------------------------------------
-- Outcome tracking: what actually happened to each pool after we scored it.
-- ---------------------------------------------------------------------------

-- One row per pool per checkpoint. t0 is written when the pool is first seen;
-- the rest are filled by the observer once each checkpoint falls due.
CREATE TABLE IF NOT EXISTS observations (
  id            BIGSERIAL PRIMARY KEY,
  pool_address  TEXT NOT NULL REFERENCES pools(pool_address) ON DELETE CASCADE,
  base_mint     TEXT NOT NULL,
  checkpoint    TEXT NOT NULL CHECK (checkpoint IN ('t0','t1h','t6h','t24h')),
  due_at        TIMESTAMPTZ,
  observed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- false when the data source no longer returns the token at all, which is
  -- itself an outcome and must not be confused with a zero reading
  found         BOOLEAN NOT NULL,
  liquidity_usd DOUBLE PRECISION,
  price_usd     DOUBLE PRECISION,
  holder_count  INTEGER,
  source        TEXT NOT NULL,
  UNIQUE (pool_address, checkpoint)
);
CREATE INDEX IF NOT EXISTS observations_pool ON observations (pool_address, checkpoint);

-- The label the backtest scores against.
CREATE TABLE IF NOT EXISTS outcomes (
  pool_address             TEXT PRIMARY KEY REFERENCES pools(pool_address) ON DELETE CASCADE,
  label                    TEXT NOT NULL CHECK (label IN ('rug','gone','survived','pending')),
  reason                   TEXT NOT NULL,
  decided_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at_checkpoint    TEXT,
  baseline_liquidity_usd   DOUBLE PRECISION,
  baseline_price_usd       DOUBLE PRECISION,
  worst_liquidity_drop_pct DOUBLE PRECISION,
  worst_price_drop_pct     DOUBLE PRECISION
);
CREATE INDEX IF NOT EXISTS outcomes_label ON outcomes (label);

-- Briefs are queued before they are sent, so a send failure costs the delivery
-- and nothing else: the scan's data is already committed, and the next run
-- picks the brief up again.
ALTER TABLE briefs ADD COLUMN IF NOT EXISTS status          TEXT NOT NULL DEFAULT 'pending'
  CONSTRAINT briefs_status_valid CHECK (status IN ('pending','sent','expired'));
ALTER TABLE briefs ADD COLUMN IF NOT EXISTS attempts        INTEGER NOT NULL DEFAULT 0;
ALTER TABLE briefs ADD COLUMN IF NOT EXISTS last_error      TEXT;
ALTER TABLE briefs ADD COLUMN IF NOT EXISTS last_attempt_at TIMESTAMPTZ;
ALTER TABLE briefs ADD COLUMN IF NOT EXISTS created_at      TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE briefs ALTER COLUMN sent_at DROP NOT NULL;
ALTER TABLE briefs ALTER COLUMN sent_at DROP DEFAULT;
CREATE INDEX IF NOT EXISTS briefs_pending ON briefs (status, created_at) WHERE status = 'pending';

-- Top-holder shares are an indexed RPC read: expensive, rate-limited, and
-- unchanged minute to minute on a token this young. Cached per mint so a
-- re-scan of the same pool costs nothing, since each scan is its own process
-- and an in-memory cache would not survive it.
CREATE TABLE IF NOT EXISTS holder_snapshots (
  mint              TEXT PRIMARY KEY,
  top_holder_pct    DOUBLE PRECISION,
  top10_pct         DOUBLE PRECISION,
  program_owned_pct DOUBLE PRECISION,
  holder_count      INTEGER,
  source            TEXT NOT NULL,
  fetched_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS holder_snapshots_fetched ON holder_snapshots (fetched_at);
