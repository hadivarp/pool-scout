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
