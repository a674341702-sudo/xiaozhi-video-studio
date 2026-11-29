/**
 * PostgreSQL implementation of the quota-ledger store contract.
 * Pass a pg Pool-compatible object. This module does not create connections,
 * read credentials, or connect to a database by itself.
 */
function assertPool(pool) {
  if (!pool || typeof pool.connect !== 'function') throw new Error('A PostgreSQL Pool-compatible connection is required');
}

function assertReservationId(value) {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('A valid reservation UUID is required');
  }
}

function assertDayKey(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) !== value) {
    throw new Error('A valid UTC day key is required');
  }
}

function assertReserveInput({ principalId, requestId, dayKey, model, maxTokens, limits }) {
  if (typeof principalId !== 'string' || !principalId.trim() || principalId.length > 160) throw new Error('A valid quota principal is required');
  if (typeof requestId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(requestId)) throw new Error('A valid quota request ID is required');
  assertDayKey(dayKey);
  if (typeof model !== 'string' || !model.trim() || model.length > 120) throw new Error('A valid quota model is required');
  if (!Number.isSafeInteger(maxTokens) || maxTokens < 1 || maxTokens > 2147483647) throw new Error('A valid reservation token count is required');
  if (!Number.isSafeInteger(limits?.dailyRequests) || limits.dailyRequests < 1 ||
      !Number.isSafeInteger(limits?.dailyTokens) || limits.dailyTokens < 1) throw new Error('Quota limits are invalid');
}

function assertSettlementInput({ reservationId, actualTokens }) {
  assertReservationId(reservationId);
  if (!Number.isSafeInteger(actualTokens) || actualTokens < 0 || actualTokens > 2147483647) {
    throw new Error('A valid actual token count is required');
  }
}

function assertReleaseInput({ reservationId, reason }) {
  assertReservationId(reservationId);
  if (typeof reason !== 'string' || !reason.trim() || reason.length > 120) throw new Error('A valid quota release reason is required');
}

async function inTransaction(pool, operation, transactionTimeouts) {
  assertPool(pool);
  const client = await pool.connect();
  let began = false;
  try {
    await client.query('BEGIN');
    began = true;
    await client.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)", [String(transactionTimeouts.lockTimeoutMs), String(transactionTimeouts.statementTimeoutMs)]);
    const result = await operation(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    if (began) {
      try { await client.query('ROLLBACK'); } catch { /* preserve original failure */ }
    }
    throw error;
  } finally {
    client.release();
  }
}

export function createPostgresQuotaStore(pool, options = {}) {
  assertPool(pool);
  const lockTimeoutMs = options.lockTimeoutMs ?? 2000;
  const statementTimeoutMs = options.statementTimeoutMs ?? 15000;
  if (!Number.isInteger(lockTimeoutMs) || lockTimeoutMs < 100 || lockTimeoutMs > 60000 ||
      !Number.isInteger(statementTimeoutMs) || statementTimeoutMs < 100 || statementTimeoutMs > 120000) {
    throw new Error('PostgreSQL quota transaction timeouts are invalid');
  }
  const transactionTimeouts = { lockTimeoutMs, statementTimeoutMs };

  return {
    async reserveAtomic({ principalId, requestId, dayKey, model, maxTokens, limits }) {
      assertReserveInput({ principalId, requestId, dayKey, model, maxTokens, limits });
      return inTransaction(pool, async (client) => {
        // Ensure the daily bucket exists, then serialize all quota changes for
        // this merchant/day through its row lock.
        await client.query(
          'INSERT INTO xz_ai_quota_daily (principal_id, day_key) VALUES ($1, $2) ON CONFLICT (principal_id, day_key) DO NOTHING',
          [principalId, dayKey]
        );
        const bucketResult = await client.query(
          'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2 FOR UPDATE',
          [principalId, dayKey]
        );
        const bucket = bucketResult.rows?.[0];
        if (!bucket) throw new Error('Quota bucket could not be locked');
        if (!Number.isInteger(limits?.dailyRequests) || limits.dailyRequests < 1 || !Number.isInteger(limits?.dailyTokens) || limits.dailyTokens < 1) {
          throw new Error('Quota limits are invalid');
        }

        // Validate persisted counters before honoring even an idempotent retry.
        // A duplicate request must not be treated as healthy while its quota
        // bucket is corrupt or outside the safe integer range.
        const requests = Number(bucket.request_count);
        const usedTokens = Number(bucket.used_tokens);
        const pendingTokens = Number(bucket.pending_tokens);
        if (![requests, usedTokens, pendingTokens].every(Number.isSafeInteger) || requests < 0 || usedTokens < 0 || pendingTokens < 0) {
          throw new Error('Stored quota counters are invalid');
        }

        const existingResult = await client.query(
          'SELECT id, day_key, model, reserved_tokens, status FROM xz_ai_quota_reservations WHERE principal_id = $1 AND request_id = $2 FOR UPDATE',
          [principalId, requestId]
        );
        const existing = existingResult.rows?.[0];
        if (existing) {
          if (existing.status === 'pending') {
            const sameReservation = existing.day_key === dayKey
              && existing.model === model
              && Number(existing.reserved_tokens) === maxTokens;
            if (!sameReservation) return { allowed: false, reason: 'request_id_payload_conflict' };
            return { allowed: true, requestId, reservationId: existing.id };
          }
          return { allowed: false, reason: 'request_already_finalized' };
        }

        if (requests >= limits.dailyRequests) return { allowed: false, reason: 'daily_request_quota_exceeded' };
        if (pendingTokens > limits.dailyTokens || usedTokens > limits.dailyTokens - pendingTokens ||
            maxTokens > limits.dailyTokens - pendingTokens - usedTokens) {
          return { allowed: false, reason: 'daily_token_quota_exceeded' };
        }

        const inserted = await client.query(
          'INSERT INTO xz_ai_quota_reservations (principal_id, request_id, day_key, model, reserved_tokens, status) VALUES ($1, $2, $3, $4, $5, \'pending\') RETURNING id',
          [principalId, requestId, dayKey, model, maxTokens]
        );
        const reservationId = inserted.rows?.[0]?.id;
        if (typeof reservationId !== 'string' || !reservationId) throw new Error('Quota reservation insert returned no ID');
        const bucketUpdate = await client.query(
          'UPDATE xz_ai_quota_daily SET request_count = request_count + 1, pending_tokens = pending_tokens + $3, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2 AND request_count < 2147483647 AND pending_tokens <= 9223372036854775807 - $3',
          [principalId, dayKey, maxTokens]
        );
        if (bucketUpdate.rowCount !== 1) {
          throw new Error('Quota bucket changed or reached a database counter limit during reservation');
        }
        return { allowed: true, requestId, reservationId };
      }, transactionTimeouts);
    },

    async settleAtomic({ reservationId, actualTokens }) {
      assertSettlementInput({ reservationId, actualTokens });
      return inTransaction(pool, async (client) => {
        // Read identifiers first, then lock daily bucket before reservation.
        // All mutation paths use this same lock order to avoid deadlocks with reserve.
        const identityResult = await client.query(
          'SELECT principal_id, day_key FROM xz_ai_quota_reservations WHERE id = $1',
          [reservationId]
        );
        const identity = identityResult.rows?.[0];
        if (!identity) return { settled: false, reason: 'reservation_not_pending' };
        await client.query(
          'SELECT principal_id FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2 FOR UPDATE',
          [identity.principal_id, identity.day_key]
        );
        const result = await client.query(
          'SELECT principal_id, day_key, reserved_tokens, actual_tokens, release_reason, status FROM xz_ai_quota_reservations WHERE id = $1 FOR UPDATE',
          [reservationId]
        );
        const reservation = result.rows?.[0];
        if (!reservation) return { settled: false, reason: 'reservation_not_pending' };
        if (reservation.status === 'settled') {
          return Number(reservation.actual_tokens) === actualTokens
            ? { settled: true, alreadySettled: true }
            : { settled: false, reason: 'settlement_payload_conflict' };
        }
        if (reservation.status !== 'pending') return { settled: false, reason: 'reservation_not_pending' };
        const reservedTokens = Number(reservation.reserved_tokens);
        if (!Number.isSafeInteger(reservedTokens) || actualTokens > reservedTokens) return { settled: false, reason: 'actual_usage_exceeds_reservation' };
        const bucketUpdate = await client.query(
          'UPDATE xz_ai_quota_daily SET pending_tokens = pending_tokens - $3, used_tokens = used_tokens + $4, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2 AND pending_tokens >= $3 AND used_tokens <= 2147483647 - $4',
          [reservation.principal_id, reservation.day_key, reservedTokens, actualTokens]
        );
        if (bucketUpdate.rowCount === 0) {
          throw new Error('Quota bucket is missing or its counters cannot safely settle this reservation');
        }
        const reservationUpdate = await client.query(
          "UPDATE xz_ai_quota_reservations SET status = 'settled', actual_tokens = $2, finalized_at = NOW() WHERE id = $1 AND status = 'pending'",
          [reservationId, actualTokens]
        );
        if (reservationUpdate.rowCount !== 1) {
          throw new Error('Quota reservation changed before settlement could be finalized');
        }
        return { settled: true };
      }, transactionTimeouts);
    },

    async releaseAtomic({ reservationId, reason }) {
      assertReleaseInput({ reservationId, reason });
      return inTransaction(pool, async (client) => {
        // Keep the same daily-bucket -> reservation lock order as reserve/settle.
        const identityResult = await client.query(
          'SELECT principal_id, day_key FROM xz_ai_quota_reservations WHERE id = $1',
          [reservationId]
        );
        const identity = identityResult.rows?.[0];
        if (!identity) return { released: false, reason: 'reservation_not_pending' };
        await client.query(
          'SELECT principal_id FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2 FOR UPDATE',
          [identity.principal_id, identity.day_key]
        );
        const result = await client.query(
          'SELECT principal_id, day_key, reserved_tokens, status FROM xz_ai_quota_reservations WHERE id = $1 FOR UPDATE',
          [reservationId]
        );
        const reservation = result.rows?.[0];
        if (!reservation) return { released: false, reason: 'reservation_not_pending' };
        if (reservation.status === 'released') {
          return reservation.release_reason === reason
            ? { released: true, alreadyReleased: true }
            : { released: false, reason: 'release_payload_conflict' };
        }
        if (reservation.status !== 'pending') return { released: false, reason: 'reservation_not_pending' };
        const reservedTokens = Number(reservation.reserved_tokens);
        if (!Number.isSafeInteger(reservedTokens) || reservedTokens < 1) throw new Error('Stored reservation token count is invalid');
        const bucketUpdate = await client.query(
          'UPDATE xz_ai_quota_daily SET request_count = request_count - 1, pending_tokens = pending_tokens - $3, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2 AND request_count >= 1 AND pending_tokens >= $3',
          [reservation.principal_id, reservation.day_key, reservedTokens]
        );
        if (bucketUpdate.rowCount === 0) {
          throw new Error('Quota bucket is missing or its counters cannot safely release this reservation');
        }
        const reservationUpdate = await client.query(
          "UPDATE xz_ai_quota_reservations SET status = 'released', release_reason = $2, finalized_at = NOW() WHERE id = $1 AND status = 'pending'",
          [reservationId, reason]
        );
        if (reservationUpdate.rowCount !== 1) {
          throw new Error('Quota reservation changed before release could be finalized');
        }
        return { released: true };
      }, transactionTimeouts);
    }
  };
}
