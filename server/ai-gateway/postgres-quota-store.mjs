/**
 * PostgreSQL implementation of the quota-ledger store contract.
 * Pass a pg Pool-compatible object. This module does not create connections,
 * read credentials, or connect to a database by itself.
 */
function assertPool(pool) {
  if (!pool || typeof pool.connect !== 'function') throw new Error('A PostgreSQL Pool-compatible connection is required');
}

async function inTransaction(pool, operation) {
  assertPool(pool);
  const client = await pool.connect();
  let began = false;
  try {
    await client.query('BEGIN');
    began = true;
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

export function createPostgresQuotaStore(pool) {
  assertPool(pool);

  return {
    async reserveAtomic({ principalId, requestId, dayKey, model, maxTokens, limits }) {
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

        const requests = Number(bucket.request_count);
        const usedTokens = Number(bucket.used_tokens);
        const pendingTokens = Number(bucket.pending_tokens);
        if (![requests, usedTokens, pendingTokens].every(Number.isSafeInteger) || requests < 0 || usedTokens < 0 || pendingTokens < 0) {
          throw new Error('Stored quota counters are invalid');
        }
        if (requests >= limits.dailyRequests) return { allowed: false, reason: 'daily_request_quota_exceeded' };
        if (usedTokens + pendingTokens + maxTokens > limits.dailyTokens) return { allowed: false, reason: 'daily_token_quota_exceeded' };

        const inserted = await client.query(
          'INSERT INTO xz_ai_quota_reservations (principal_id, request_id, day_key, model, reserved_tokens, status) VALUES ($1, $2, $3, $4, $5, \'pending\') RETURNING id',
          [principalId, requestId, dayKey, model, maxTokens]
        );
        const reservationId = inserted.rows?.[0]?.id;
        if (typeof reservationId !== 'string' || !reservationId) throw new Error('Quota reservation insert returned no ID');
        await client.query(
          'UPDATE xz_ai_quota_daily SET request_count = request_count + 1, pending_tokens = pending_tokens + $3, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2',
          [principalId, dayKey, maxTokens]
        );
        return { allowed: true, requestId, reservationId };
      });
    },

    async settleAtomic({ reservationId, actualTokens }) {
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
        await client.query(
          'UPDATE xz_ai_quota_daily SET pending_tokens = pending_tokens - $3, used_tokens = used_tokens + $4, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2',
          [reservation.principal_id, reservation.day_key, reservedTokens, actualTokens]
        );
        await client.query(
          "UPDATE xz_ai_quota_reservations SET status = 'settled', actual_tokens = $2, finalized_at = NOW() WHERE id = $1",
          [reservationId, actualTokens]
        );
        return { settled: true };
      });
    },

    async releaseAtomic({ reservationId, reason }) {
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
        await client.query(
          'UPDATE xz_ai_quota_daily SET request_count = request_count - 1, pending_tokens = pending_tokens - $3, updated_at = NOW() WHERE principal_id = $1 AND day_key = $2',
          [reservation.principal_id, reservation.day_key, reservedTokens]
        );
        await client.query(
          "UPDATE xz_ai_quota_reservations SET status = 'released', release_reason = $2, finalized_at = NOW() WHERE id = $1",
          [reservationId, reason]
        );
        return { released: true };
      });
    }
  };
}
