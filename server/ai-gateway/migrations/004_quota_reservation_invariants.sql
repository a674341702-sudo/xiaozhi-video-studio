-- Add database-enforced reservation state invariants.
-- Safe to re-run: each named constraint is added only when absent.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'xz_ai_quota_actual_not_over_reserved'
      AND conrelid = 'xz_ai_quota_reservations'::regclass
  ) THEN
    ALTER TABLE xz_ai_quota_reservations
      ADD CONSTRAINT xz_ai_quota_actual_not_over_reserved
      CHECK (actual_tokens IS NULL OR actual_tokens <= reserved_tokens);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'xz_ai_quota_reservation_state_fields'
      AND conrelid = 'xz_ai_quota_reservations'::regclass
  ) THEN
    ALTER TABLE xz_ai_quota_reservations
      ADD CONSTRAINT xz_ai_quota_reservation_state_fields
      CHECK (
        (status = 'pending'
          AND actual_tokens IS NULL
          AND release_reason IS NULL
          AND finalized_at IS NULL)
        OR
        (status = 'settled'
          AND actual_tokens IS NOT NULL
          AND release_reason IS NULL
          AND finalized_at IS NOT NULL)
        OR
        (status = 'released'
          AND actual_tokens IS NULL
          AND release_reason IS NOT NULL
          AND finalized_at IS NOT NULL)
      );
  END IF;
END
$$;
