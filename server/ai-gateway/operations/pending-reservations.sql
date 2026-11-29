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
  (d.principal_id IS NOT NULL) AS daily_bucket_exists,
  d.request_count,
  d.used_tokens,
  d.pending_tokens
FROM xz_ai_quota_reservations AS r
LEFT JOIN xz_ai_quota_daily AS d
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
  COALESCE(d.principal_id, t.principal_id) AS principal_id,
  COALESCE(d.day_key, t.day_key) AS day_key,
  (d.principal_id IS NOT NULL) AS daily_bucket_exists,
  d.request_count,
  COALESCE(t.expected_request_count, 0) AS expected_request_count,
  d.used_tokens,
  COALESCE(t.expected_used_tokens, 0) AS expected_used_tokens,
  d.pending_tokens,
  COALESCE(t.expected_pending_tokens, 0) AS expected_pending_tokens
FROM xz_ai_quota_daily AS d
FULL OUTER JOIN reservation_totals AS t
  ON t.principal_id = d.principal_id
 AND t.day_key = d.day_key
WHERE d.principal_id IS NULL
   OR t.principal_id IS NULL
   OR d.request_count <> COALESCE(t.expected_request_count, 0)
   OR d.used_tokens <> COALESCE(t.expected_used_tokens, 0)
   OR d.pending_tokens <> COALESCE(t.expected_pending_tokens, 0)
ORDER BY COALESCE(d.day_key, t.day_key) DESC,
         COALESCE(d.principal_id, t.principal_id);


-- 3) Reservation state-integrity audit.
-- These conditions should be impossible through the adapter's normal transaction
-- paths, but can expose manual edits, legacy rows, or schema drift. This report
-- is read-only; investigate each row before making any correction.
SELECT
  r.id AS reservation_id,
  r.principal_id,
  r.request_id,
  r.day_key,
  r.status,
  r.reserved_tokens,
  r.actual_tokens,
  r.release_reason,
  r.created_at,
  r.finalized_at,
  CASE
    WHEN r.status = 'pending'
      AND (r.actual_tokens IS NOT NULL OR r.release_reason IS NOT NULL OR r.finalized_at IS NOT NULL)
      THEN 'pending_row_has_finalization_fields'
    WHEN r.status = 'settled'
      AND (r.actual_tokens IS NULL OR r.actual_tokens < 0
        OR r.actual_tokens > r.reserved_tokens
        OR r.release_reason IS NOT NULL OR r.finalized_at IS NULL)
      THEN 'settled_row_fields_inconsistent'
    WHEN r.status = 'released'
      AND (r.actual_tokens IS NOT NULL OR r.release_reason IS NULL
        OR r.finalized_at IS NULL)
      THEN 'released_row_fields_inconsistent'
    ELSE 'unknown_status_or_schema_drift'
  END AS integrity_issue
FROM xz_ai_quota_reservations AS r
WHERE
  (r.status = 'pending'
    AND (r.actual_tokens IS NOT NULL OR r.release_reason IS NOT NULL OR r.finalized_at IS NOT NULL))
  OR (r.status = 'settled'
    AND (r.actual_tokens IS NULL OR r.actual_tokens < 0
      OR r.actual_tokens > r.reserved_tokens
      OR r.release_reason IS NOT NULL OR r.finalized_at IS NULL))
  OR (r.status = 'released'
    AND (r.actual_tokens IS NOT NULL OR r.release_reason IS NULL
      OR r.finalized_at IS NULL))
  OR r.status IS NULL
  OR r.status NOT IN ('pending', 'settled', 'released')
ORDER BY r.created_at ASC
LIMIT 500;
