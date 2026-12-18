-- The lending service's tables. The service runs this when it starts; every statement may run again.

CREATE TABLE IF NOT EXISTS members (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT,
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS tools (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  deposit_cents BIGINT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS loans (
  id BIGSERIAL PRIMARY KEY,
  member_id BIGINT NOT NULL REFERENCES members (id),
  tool_id BIGINT NOT NULL REFERENCES tools (id),
  days INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'out' CHECK (status IN ('out', 'returned')),
  late_fee_cents BIGINT NOT NULL DEFAULT 0
);
