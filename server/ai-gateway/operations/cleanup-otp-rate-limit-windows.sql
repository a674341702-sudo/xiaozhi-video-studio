-- Run from a scheduled, privileged maintenance job.
-- Retain recent buckets for abuse investigation; never run on the request path.
DELETE FROM xz_merchant_otp_attempt_windows
WHERE window_started_at < NOW() - INTERVAL '24 hours';
