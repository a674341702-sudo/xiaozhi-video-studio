-- READ-ONLY quota reconciliation report.
-- Supply a cutoff timestamp as $1 (for example, NOW() - INTERVAL '15 minutes').
-- Do not release reservations solely because they are old: the provider may
-- have completed and billed a request even if the application lost its response.

-- 1) Pending reservations older than the operator-selected cutoff.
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

-- 2) Counter drift audit across all daily buckets.
-- Any returned row requires investigation; this query never repairs counters.
WITH reservation_totals AS (
  SELECT
    principal_id,
    day_key,
    COUNT(*) FILTER (WHERE status IN ('pending', 'settled'))::INTEGER AS expected_request_count,
    COALESCE(SUM(actual_tokens) FILTER (WHERE status = 'settled'), 0)::BIGINT AS expected_used_tokens,
    COALESCE(SUM(reserved_tokens) FILTER (WHERE status = 'pending'), 0)::BIGINT AS expected_pending_tokens
  FROM xz_ai_quota_reservations
  GROUP BY principal_id, day_key
)
SELECT
  d.principal_id,
  d.day_key,
  d.request_count,
  COALESCE(t.expected_request_count, 0) AS expected_request_count,
  d.used_tokens,
  COALESCE(t.expected_used_tokens, 0) AS expected_used_tokens,
  d.pending_tokens,
  COALESCE(t.expected_pending_tokens, 0) AS expected_pending_tokens
FROM xz_ai_quota_daily AS d
LEFT JOIN reservation_totals AS t
  ON t.principal_id = d.principal_id
 AND t.day_key = d.day_key
WHERE d.request_count <> COALESCE(t.expected_request_count, 0)
   OR d.used_tokens <> COALESCE(t.expected_used_tokens, 0)
   OR d.pending_tokens <> COALESCE(t.expected_pending_tokens, 0)
ORDER BY d.day_key DESC, d.principal_id;
