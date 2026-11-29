CREATE TABLE IF NOT EXISTS xz_merchant_otp_attempt_windows (
  bucket_key VARCHAR(80) PRIMARY KEY,
  window_started_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts > 0)
);

CREATE INDEX IF NOT EXISTS xz_merchant_otp_attempt_windows_expiry_idx
  ON xz_merchant_otp_attempt_windows (window_started_at);
