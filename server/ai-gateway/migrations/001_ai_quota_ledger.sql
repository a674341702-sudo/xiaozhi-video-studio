CREATE TABLE IF NOT EXISTS xz_ai_quota_daily (
  principal_id VARCHAR(160) NOT NULL,
  day_key DATE NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  used_tokens BIGINT NOT NULL DEFAULT 0 CHECK (used_tokens >= 0),
  pending_tokens BIGINT NOT NULL DEFAULT 0 CHECK (pending_tokens >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (principal_id, day_key)
);

CREATE TABLE IF NOT EXISTS xz_ai_quota_reservations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id VARCHAR(160) NOT NULL,
  request_id VARCHAR(128) NOT NULL,
  day_key DATE NOT NULL,
  model VARCHAR(120) NOT NULL,
  reserved_tokens INTEGER NOT NULL CHECK (reserved_tokens > 0),
  actual_tokens INTEGER CHECK (actual_tokens IS NULL OR actual_tokens >= 0),
  status VARCHAR(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'released')),
  release_reason VARCHAR(120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finalized_at TIMESTAMPTZ,
  UNIQUE (principal_id, request_id),
  FOREIGN KEY (principal_id, day_key)
    REFERENCES xz_ai_quota_daily (principal_id, day_key)
);

CREATE INDEX IF NOT EXISTS xz_ai_quota_reservations_pending_idx
  ON xz_ai_quota_reservations (created_at)
  WHERE status = 'pending';
