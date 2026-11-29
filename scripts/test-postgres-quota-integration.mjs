import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createPostgresQuotaStore } from '../server/ai-gateway/postgres-quota-store.mjs';

const connectionString = process.env.XIAOZHI_QUOTA_TEST_DATABASE_URL;
if (!connectionString) {
  console.log('PostgreSQL integration tests skipped (XIAOZHI_QUOTA_TEST_DATABASE_URL is not set)');
} else {
  const parsed = new URL(connectionString);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));
  if (!/(^|_)(test|testing)$/.test(databaseName) && databaseName !== 'xiaozhi_quota_test') {
    throw new Error('Refusing PostgreSQL integration tests: database name must end in _test/_testing or equal xiaozhi_quota_test');
  }

  const pg = await import('pg');
  const { Pool } = pg;
  const adminPool = new Pool({ connectionString, max: 2, connectionTimeoutMillis: 5000 });
  const schema = 'xz_quota_it_' + randomBytes(8).toString('hex');
  let testPool;
  try {
    await adminPool.query('SELECT 1');
    await adminPool.query('CREATE SCHEMA "' + schema + '"');
    testPool = new Pool({
      connectionString,
      max: 12,
      connectionTimeoutMillis: 5000,
      options: '-c search_path=' + schema
    });
    const migration = await readFile(new URL('../server/ai-gateway/migrations/001_ai_quota_ledger.sql', import.meta.url), 'utf8');
    await testPool.query(migration);
    const invariantsMigration = await readFile(new URL('../server/ai-gateway/migrations/004_quota_reservation_invariants.sql', import.meta.url), 'utf8');
    await testPool.query(invariantsMigration);
    // Re-applying the invariant migration must be safe and must not duplicate constraints.
    await testPool.query(invariantsMigration);
    const invariantCount = await testPool.query(
      "SELECT COUNT(*)::INTEGER AS count FROM pg_constraint WHERE conrelid = 'xz_ai_quota_reservations'::regclass AND conname IN ('xz_ai_quota_actual_not_over_reserved', 'xz_ai_quota_reservation_state_fields')"
    );
    assert.equal(Number(invariantCount.rows[0].count), 2, 're-running migration must leave exactly one copy of each invariant');

    // Exercise the actual PostgreSQL CHECK constraints, not only their SQL text.
    const constraintPrincipal = 'constraint-check-' + randomBytes(6).toString('hex');
    const constraintDay = new Date().toISOString().slice(0, 10);
    await testPool.query(
      'INSERT INTO xz_ai_quota_daily (principal_id, day_key) VALUES ($1, $2)',
      [constraintPrincipal, constraintDay]
    );
    await assert.rejects(
      () => testPool.query(
        "INSERT INTO xz_ai_quota_reservations (principal_id, request_id, day_key, model, reserved_tokens, actual_tokens, status) VALUES ($1, $2, $3, 'qwen3.7-plus', 100, 101, 'settled')",
        [constraintPrincipal, 'constraint_over_reserved_001', constraintDay]
      ),
      (error) => error.code === '23514'
    );
    await assert.rejects(
      () => testPool.query(
        "INSERT INTO xz_ai_quota_reservations (principal_id, request_id, day_key, model, reserved_tokens, actual_tokens, status) VALUES ($1, $2, $3, 'qwen3.7-plus', 100, 10, 'pending')",
        [constraintPrincipal, 'constraint_pending_fields_01', constraintDay]
      ),
      (error) => error.code === '23514'
    );

    const store = createPostgresQuotaStore(testPool);
    const principalId = 'integration-' + randomBytes(6).toString('hex');
    const dayKey = new Date().toISOString().slice(0, 10);
    const limits = { dailyRequests: 5, dailyTokens: 5000 };
    const attempts = await Promise.all(Array.from({ length: 20 }, (_, i) => store.reserveAtomic({
      principalId,
      requestId: 'integration_request_' + String(i).padStart(4, '0'),
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 500,
      limits
    })));
    assert.equal(attempts.filter((x) => x.allowed).length, 5, 'concurrent reservations must enforce daily request limit');
    assert.equal(attempts.filter((x) => !x.allowed && x.reason === 'daily_request_quota_exceeded').length, 15);

    const accepted = attempts.filter((x) => x.allowed);
    const retry = await store.reserveAtomic({
      principalId,
      requestId: 'integration_request_0000',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 500,
      limits
    });
    assert.deepEqual(retry, accepted[0], 'pending reservation retry must be idempotent');

    const settled = await store.settleAtomic({ reservationId: accepted[0].reservationId, actualTokens: 240 });
    assert.deepEqual(settled, { settled: true });
    assert.deepEqual(await store.settleAtomic({ reservationId: accepted[0].reservationId, actualTokens: 240 }), { settled: true, alreadySettled: true });
    assert.deepEqual(await store.settleAtomic({ reservationId: accepted[0].reservationId, actualTokens: 241 }), { settled: false, reason: 'settlement_payload_conflict' });

    assert.deepEqual(await store.releaseAtomic({ reservationId: accepted[1].reservationId, reason: 'integration_cleanup' }), { released: true });
    assert.deepEqual(await store.releaseAtomic({ reservationId: accepted[1].reservationId, reason: 'integration_cleanup' }), { released: true, alreadyReleased: true });
    assert.deepEqual(await store.releaseAtomic({ reservationId: accepted[1].reservationId, reason: 'different_reason' }), { released: false, reason: 'release_payload_conflict' });

    const bucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [principalId, dayKey]
    );
    assert.equal(Number(bucket.rows[0].request_count), 4, 'one settled and one released request leave four counted requests');
    assert.equal(Number(bucket.rows[0].used_tokens), 240);
    assert.equal(Number(bucket.rows[0].pending_tokens), 1500);

    const broken = await store.settleAtomic({ reservationId: accepted[2].reservationId, actualTokens: 501 });
    assert.deepEqual(broken, { settled: false, reason: 'actual_usage_exceeds_reservation' });

    // Concurrent retries with the same request ID must create exactly one reservation.
    const retryPrincipal = 'same-request-' + randomBytes(6).toString('hex');
    const duplicateAttempts = await Promise.all(Array.from({ length: 12 }, () => store.reserveAtomic({
      principalId: retryPrincipal,
      requestId: 'same_request_id_0001',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 300,
      limits: { dailyRequests: 20, dailyTokens: 2000 }
    })));
    assert.equal(duplicateAttempts.filter((x) => x.allowed).length, 12);
    assert.equal(new Set(duplicateAttempts.map((x) => x.reservationId)).size, 1, 'concurrent duplicate retries must share one reservation ID');
    const duplicateBucket = await testPool.query(
      'SELECT request_count, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [retryPrincipal, dayKey]
    );
    assert.equal(Number(duplicateBucket.rows[0].request_count), 1, 'duplicate request ID must increment request count once');
    assert.equal(Number(duplicateBucket.rows[0].pending_tokens), 300, 'duplicate request ID must reserve tokens once');

    // Distinct requests racing for the final token capacity must not oversubscribe it.
    const tokenRacePrincipal = 'token-race-' + randomBytes(6).toString('hex');
    const tokenRaceAttempts = await Promise.all(Array.from({ length: 20 }, (_, i) => store.reserveAtomic({
      principalId: tokenRacePrincipal,
      requestId: 'token_race_' + String(i).padStart(4, '0'),
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 250,
      limits: { dailyRequests: 30, dailyTokens: 1000 }
    })));
    assert.equal(tokenRaceAttempts.filter((x) => x.allowed).length, 4, 'concurrent reservations must not exceed the daily token budget');
    const tokenRaceBucket = await testPool.query(
      'SELECT request_count, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [tokenRacePrincipal, dayKey]
    );
    assert.equal(Number(tokenRaceBucket.rows[0].request_count), 4);
    assert.equal(Number(tokenRaceBucket.rows[0].pending_tokens), 1000, 'pending tokens must equal the exact budget under contention');

    // Inject a failure after the daily counters are updated but before the
    // reservation is finalized. The transaction must roll back both writes.
    const rollbackPrincipal = 'rollback-check-' + randomBytes(6).toString('hex');
    const rollbackReservation = await store.reserveAtomic({
      principalId: rollbackPrincipal,
      requestId: 'rollback_test_request_01',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 400,
      limits: { dailyRequests: 10, dailyTokens: 2000 }
    });
    assert.equal(rollbackReservation.allowed, true);
    await testPool.query(`
      CREATE FUNCTION xz_test_fail_settlement() RETURNS trigger
      LANGUAGE plpgsql AS $trigger$
      BEGIN
        IF NEW.status IN ('settled', 'released') THEN
          RAISE EXCEPTION 'intentional integration-test finalization failure';
        END IF;
        RETURN NEW;
      END
      $trigger$;
    `);
    await testPool.query(`
      CREATE TRIGGER xz_test_fail_settlement_trigger
      BEFORE UPDATE ON xz_ai_quota_reservations
      FOR EACH ROW EXECUTE FUNCTION xz_test_fail_settlement()
    `);
    await assert.rejects(
      () => store.settleAtomic({ reservationId: rollbackReservation.reservationId, actualTokens: 180 }),
      /intentional integration-test finalization failure/
    );
    const afterRollbackBucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [rollbackPrincipal, dayKey]
    );
    const afterRollbackReservation = await testPool.query(
      'SELECT status, actual_tokens, finalized_at FROM xz_ai_quota_reservations WHERE id = $1',
      [rollbackReservation.reservationId]
    );
    assert.equal(Number(afterRollbackBucket.rows[0].request_count), 1);
    assert.equal(Number(afterRollbackBucket.rows[0].used_tokens), 0, 'failed settlement must not increase used tokens');
    assert.equal(Number(afterRollbackBucket.rows[0].pending_tokens), 400, 'failed settlement must restore pending tokens');
    assert.equal(afterRollbackReservation.rows[0].status, 'pending', 'failed settlement must leave reservation pending');
    assert.equal(afterRollbackReservation.rows[0].actual_tokens, null);
    assert.equal(afterRollbackReservation.rows[0].finalized_at, null);
    await testPool.query('DROP TRIGGER xz_test_fail_settlement_trigger ON xz_ai_quota_reservations');
    await testPool.query('DROP FUNCTION xz_test_fail_settlement()');
    assert.deepEqual(
      await store.settleAtomic({ reservationId: rollbackReservation.reservationId, actualTokens: 180 }),
      { settled: true },
      'reservation should remain safely retryable after transaction rollback'
    );

    // The release path must also roll back its counter changes if finalization fails.
    const releaseRollbackPrincipal = 'release-rollback-' + randomBytes(6).toString('hex');
    const releaseRollbackReservation = await store.reserveAtomic({
      principalId: releaseRollbackPrincipal,
      requestId: 'release_rollback_request_01',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 350,
      limits: { dailyRequests: 10, dailyTokens: 2000 }
    });
    assert.equal(releaseRollbackReservation.allowed, true);
    await testPool.query(`
      CREATE FUNCTION xz_test_fail_release() RETURNS trigger
      LANGUAGE plpgsql AS $trigger$
      BEGIN
        IF NEW.status = 'released' THEN
          RAISE EXCEPTION 'intentional integration-test release failure';
        END IF;
        RETURN NEW;
      END
      $trigger$;
    `);
    await testPool.query(`
      CREATE TRIGGER xz_test_fail_release_trigger
      BEFORE UPDATE ON xz_ai_quota_reservations
      FOR EACH ROW EXECUTE FUNCTION xz_test_fail_release()
    `);
    await assert.rejects(
      () => store.releaseAtomic({ reservationId: releaseRollbackReservation.reservationId, reason: 'integration_release_failure' }),
      /intentional integration-test release failure/
    );
    const afterReleaseRollbackBucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [releaseRollbackPrincipal, dayKey]
    );
    const afterReleaseRollbackReservation = await testPool.query(
      'SELECT status, release_reason, finalized_at FROM xz_ai_quota_reservations WHERE id = $1',
      [releaseRollbackReservation.reservationId]
    );
    assert.equal(Number(afterReleaseRollbackBucket.rows[0].request_count), 1);
    assert.equal(Number(afterReleaseRollbackBucket.rows[0].used_tokens), 0);
    assert.equal(Number(afterReleaseRollbackBucket.rows[0].pending_tokens), 350, 'failed release must restore pending tokens');
    assert.equal(afterReleaseRollbackReservation.rows[0].status, 'pending');
    assert.equal(afterReleaseRollbackReservation.rows[0].release_reason, null);
    assert.equal(afterReleaseRollbackReservation.rows[0].finalized_at, null);
    await testPool.query('DROP TRIGGER xz_test_fail_release_trigger ON xz_ai_quota_reservations');
    await testPool.query('DROP FUNCTION xz_test_fail_release()');
    assert.deepEqual(
      await store.releaseAtomic({ reservationId: releaseRollbackReservation.reservationId, reason: 'integration_release_failure' }),
      { released: true },
      'reservation should remain safely releasable after transaction rollback'
    );

    // Simulate a lost COMMIT acknowledgement: PostgreSQL commits, but the
    // application sees a connection error. Retrying must detect the final state
    // and must not apply quota counters a second time.
    function poolWithLostCommitAcknowledgement(basePool) {
      let loseNextCommit = true;
      return {
        async connect() {
          const client = await basePool.connect();
          return {
            async query(sql, params) {
              const result = await client.query(sql, params);
              if (sql === 'COMMIT' && loseNextCommit) {
                loseNextCommit = false;
                throw new Error('simulated lost COMMIT acknowledgement');
              }
              return result;
            },
            release() { client.release(); }
          };
        }
      };
    }

    const ambiguousSettlePrincipal = 'ambiguous-settle-' + randomBytes(6).toString('hex');
    const ambiguousSettleReservation = await store.reserveAtomic({
      principalId: ambiguousSettlePrincipal,
      requestId: 'ambiguous_settle_request_01',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 275,
      limits: { dailyRequests: 10, dailyTokens: 2000 }
    });
    assert.equal(ambiguousSettleReservation.allowed, true);
    const ambiguousSettleStore = createPostgresQuotaStore(poolWithLostCommitAcknowledgement(testPool));
    await assert.rejects(
      () => ambiguousSettleStore.settleAtomic({ reservationId: ambiguousSettleReservation.reservationId, actualTokens: 190 }),
      /simulated lost COMMIT acknowledgement/
    );
    assert.deepEqual(
      await store.settleAtomic({ reservationId: ambiguousSettleReservation.reservationId, actualTokens: 190 }),
      { settled: true, alreadySettled: true },
      'retry after an ambiguous successful commit must be idempotent'
    );
    const ambiguousSettleBucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [ambiguousSettlePrincipal, dayKey]
    );
    assert.equal(Number(ambiguousSettleBucket.rows[0].request_count), 1);
    assert.equal(Number(ambiguousSettleBucket.rows[0].used_tokens), 190, 'ambiguous settlement must count actual usage once');
    assert.equal(Number(ambiguousSettleBucket.rows[0].pending_tokens), 0);

    const ambiguousReleasePrincipal = 'ambiguous-release-' + randomBytes(6).toString('hex');
    const ambiguousReleaseReservation = await store.reserveAtomic({
      principalId: ambiguousReleasePrincipal,
      requestId: 'ambiguous_release_request_01',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 225,
      limits: { dailyRequests: 10, dailyTokens: 2000 }
    });
    assert.equal(ambiguousReleaseReservation.allowed, true);
    const ambiguousReleaseStore = createPostgresQuotaStore(poolWithLostCommitAcknowledgement(testPool));
    await assert.rejects(
      () => ambiguousReleaseStore.releaseAtomic({ reservationId: ambiguousReleaseReservation.reservationId, reason: 'ambiguous_commit_test' }),
      /simulated lost COMMIT acknowledgement/
    );
    assert.deepEqual(
      await store.releaseAtomic({ reservationId: ambiguousReleaseReservation.reservationId, reason: 'ambiguous_commit_test' }),
      { released: true, alreadyReleased: true },
      'retry after an ambiguous release commit must be idempotent'
    );
    const ambiguousReleaseBucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [ambiguousReleasePrincipal, dayKey]
    );
    assert.equal(Number(ambiguousReleaseBucket.rows[0].request_count), 0);
    assert.equal(Number(ambiguousReleaseBucket.rows[0].used_tokens), 0);
    assert.equal(Number(ambiguousReleaseBucket.rows[0].pending_tokens), 0);

    // A reserve COMMIT may succeed even when its acknowledgement is lost.
    // Retrying the same request ID must return the original pending reservation
    // and must not increment the daily counters twice.
    const ambiguousReservePrincipal = 'ambiguous-reserve-' + randomBytes(6).toString('hex');
    const ambiguousReserveInput = {
      principalId: ambiguousReservePrincipal,
      requestId: 'ambiguous_reserve_request_01',
      dayKey,
      model: 'qwen3.7-plus',
      maxTokens: 320,
      limits: { dailyRequests: 10, dailyTokens: 2000 }
    };
    const ambiguousReserveStore = createPostgresQuotaStore(poolWithLostCommitAcknowledgement(testPool));
    await assert.rejects(
      () => ambiguousReserveStore.reserveAtomic(ambiguousReserveInput),
      /simulated lost COMMIT acknowledgement/
    );
    const recoveredReserve = await store.reserveAtomic(ambiguousReserveInput);
    assert.equal(recoveredReserve.allowed, true);
    assert.equal(typeof recoveredReserve.reservationId, 'string');
    const recoveredReserveBucket = await testPool.query(
      'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2',
      [ambiguousReservePrincipal, dayKey]
    );
    assert.equal(Number(recoveredReserveBucket.rows[0].request_count), 1, 'ambiguous reserve retry must count the request once');
    assert.equal(Number(recoveredReserveBucket.rows[0].pending_tokens), 320, 'ambiguous reserve retry must reserve tokens once');

    console.log('Real PostgreSQL quota integration tests passed');
  } finally {
    if (testPool) await testPool.end();
    await adminPool.query('DROP SCHEMA IF EXISTS "' + schema + '" CASCADE');
    await adminPool.end();
  }
}
