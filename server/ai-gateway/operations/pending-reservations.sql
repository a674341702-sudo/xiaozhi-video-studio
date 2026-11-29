-- Read-only reconciliation report for quota reservations.
-- Supply a cutoff timestamp (for example, NOW() - INTERVAL '15 minutes') as $1.
-- This query intentionally does not release or mutate reservations: a provider
-- request may have completed and incurred cost even if the app process crashed.
SELECT
  r.id AS reservation_id,
  r.principal_id,
  r.request_id,
  r.day_key,
  r.model,
  r.reserved_tokens,
  r.created_at,
  EXTRACT(EPOCH FROM (NOW() - r.created_at))::BIGINT AS pending_age_seconds,
  d.request_count,
  d.used_tokens,
  d.pending_tokens
FROM xz_ai_quota_reservations AS r
JOIN xz_ai_quota_daily AS d
  ON d.principal_id = r.principal_id
 AND d.day_key = r.day_key
WHERE r.status = 'pending'
  AND r.created_at < $1
ORDER BY r.created_at ASC
LIMIT 500;
