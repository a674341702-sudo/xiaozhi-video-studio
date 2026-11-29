CREATE TABLE IF NOT EXISTS xz_merchant_session_revocations (
  session_id VARCHAR(128) PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS xz_merchant_session_revocations_expiry_idx
  ON xz_merchant_session_revocations (expires_at);
