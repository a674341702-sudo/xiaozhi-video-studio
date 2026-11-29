import assert from 'node:assert/strict';
import { createPostgresQuotaStore } from '../server/ai-gateway/postgres-quota-store.mjs';

function makePool(handler) {
  const calls = [];
  let released = 0;
  const client = {
    async query(sql, params = []) {
      calls.push({ sql, params });
      return handler(sql, params, calls.length);
    },
    release() { released += 1; }
  };
  return { calls, get released() { return released; }, async connect() { return client; } };
}

const pool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: 0, used_tokens: 0, pending_tokens: 0 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [] };
  if (sql.startsWith('INSERT INTO xz_ai_quota_reservations')) return { rows: [{ id: '00000000-0000-4000-8000-000000000001' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  return { rows: [] };
});
const store = createPostgresQuotaStore(pool);
const reserved = await store.reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 400,
  limits: { dailyRequests: 20, dailyTokens: 12000 }
});
assert.deepEqual(reserved, { allowed: true, requestId: 'request_000000000001', reservationId: '00000000-0000-4000-8000-000000000001' });
assert.equal(pool.calls[0].sql, 'BEGIN');
assert.ok(pool.calls.some((call) => call.sql.includes('FOR UPDATE')), 'daily quota bucket must be row-locked');
assert.ok(pool.calls.every((call) => !call.sql.includes('merchant-1')), 'merchant input must be parameterized');
assert.equal(pool.calls.at(-1).sql, 'COMMIT');
assert.equal(pool.released, 1);

const timeoutSetting = pool.calls.find((call) => call.sql.includes("set_config('lock_timeout'"));
assert.deepEqual(timeoutSetting?.params, ['2000', '15000'], 'transactions must apply bounded default lock and statement timeouts');

const customTimeoutPool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: 0, used_tokens: 0, pending_tokens: 0 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [] };
  if (sql.startsWith('INSERT INTO xz_ai_quota_reservations')) return { rows: [{ id: '00000000-0000-4000-8000-000000000003' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  return { rows: [] };
});
await createPostgresQuotaStore(customTimeoutPool, { lockTimeoutMs: 500, statementTimeoutMs: 5000 }).reserveAtomic({
  principalId: 'merchant-timeout', requestId: 'request_timeout_000001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
});
assert.deepEqual(customTimeoutPool.calls.find((call) => call.sql.includes("set_config('lock_timeout'"))?.params, ['500', '5000']);

assert.throws(() => createPostgresQuotaStore(pool, { lockTimeoutMs: 0 }), /timeouts are invalid/);
assert.throws(() => createPostgresQuotaStore(pool, { statementTimeoutMs: 120001 }), /timeouts are invalid/);


const counterRacePool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: 0, used_tokens: 0, pending_tokens: 0 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [] };
  if (sql.startsWith('INSERT INTO xz_ai_quota_reservations')) return { rows: [{ id: '00000000-0000-4000-8000-000000000002' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 0 };
  return { rows: [] };
});
await assert.rejects(() => createPostgresQuotaStore(counterRacePool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_counter_race_001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 400, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /Quota bucket changed or reached a database counter limit/);
assert.equal(counterRacePool.calls.at(-1).sql, 'ROLLBACK', 'counter update mismatch must roll back inserted reservation');

const duplicatePool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: 1, used_tokens: 100, pending_tokens: 400 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [{ id: 'reservation-existing', day_key: '2026-11-29', model: 'qwen3.7-plus', reserved_tokens: 400, status: 'pending' }] };
  return { rows: [] };
});
const duplicate = await createPostgresQuotaStore(duplicatePool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 400, limits: { dailyRequests: 20, dailyTokens: 12000 }
});
assert.deepEqual(duplicate, { allowed: true, requestId: 'request_000000000001', reservationId: 'reservation-existing' });
assert.equal(duplicatePool.calls.some((call) => call.sql.startsWith('INSERT INTO xz_ai_quota_reservations')), false, 'idempotent retry must not create a second reservation');
assert.equal(duplicatePool.calls.some((call) => call.sql.startsWith('UPDATE xz_ai_quota_daily')), false, 'idempotent retry must not reserve quota twice');

const corruptRetryBucketPool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: -1, used_tokens: 100, pending_tokens: 400 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [{ id: 'reservation-existing', day_key: '2026-11-29', model: 'qwen3.7-plus', reserved_tokens: 400, status: 'pending' }] };
  return { rows: [] };
});
await assert.rejects(() => createPostgresQuotaStore(corruptRetryBucketPool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 400, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /Stored quota counters are invalid/);
assert.equal(corruptRetryBucketPool.calls.some((call) => call.sql.startsWith('SELECT id, day_key')), false, 'corrupt quota bucket must be rejected before honoring duplicate retry');

const conflictingRetryPool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) return { rows: [{ request_count: 1, used_tokens: 100, pending_tokens: 400 }] };
  if (sql.startsWith('SELECT id, day_key, model, reserved_tokens, status')) return { rows: [{ id: 'reservation-existing', day_key: '2026-11-29', model: 'qwen3.7-plus', reserved_tokens: 400, status: 'pending' }] };
  return { rows: [] };
});
const conflictingRetry = await createPostgresQuotaStore(conflictingRetryPool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000001', dayKey: '2026-11-29',
  model: 'qwen4-max', maxTokens: 900, limits: { dailyRequests: 20, dailyTokens: 12000 }
});
assert.deepEqual(conflictingRetry, { allowed: false, reason: 'request_id_payload_conflict' }, 'same request ID with different model/token payload must fail closed');

const settledPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  if (sql.startsWith('UPDATE xz_ai_quota_reservations')) return { rows: [], rowCount: 1 };
  return { rows: [] };
});
const settled = await createPostgresQuotaStore(settledPool).settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 250 });
assert.deepEqual(settled, { settled: true });
assert.ok(settledPool.calls.some((call) => call.sql.includes("status = 'settled'")));
assert.ok(settledPool.calls.findIndex((call) => call.sql.includes('xz_ai_quota_daily') && call.sql.includes('FOR UPDATE')) < settledPool.calls.findIndex((call) => call.sql.includes('xz_ai_quota_reservations') && call.sql.includes('FOR UPDATE')), 'settlement must lock daily bucket before reservation');
assert.equal(settledPool.calls.at(-1).sql, 'COMMIT');


const settlementFinalizeMismatchPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  if (sql.startsWith('UPDATE xz_ai_quota_reservations')) return { rows: [], rowCount: 0 };
  return { rows: [] };
});
await assert.rejects(() => createPostgresQuotaStore(settlementFinalizeMismatchPool).settleAtomic({
  reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 250
}), /changed before settlement/);
assert.equal(settlementFinalizeMismatchPool.calls.at(-1).sql, 'ROLLBACK', 'settlement counter update must roll back if reservation finalization affects no row');

const overrunPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  return { rows: [] };
});
const overrun = await createPostgresQuotaStore(overrunPool).settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 401 });
assert.equal(overrun.reason, 'actual_usage_exceeds_reservation');
assert.equal(overrunPool.calls.at(-1).sql, 'COMMIT');
assert.equal(overrunPool.calls.some((call) => call.sql.startsWith('UPDATE xz_ai_quota_daily')), false);

const releasedPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  if (sql.startsWith('UPDATE xz_ai_quota_reservations')) return { rows: [], rowCount: 1 };
  return { rows: [] };
});
assert.deepEqual(await createPostgresQuotaStore(releasedPool).releaseAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', reason: 'upstream_failed' }), { released: true });
assert.ok(releasedPool.calls.some((call) => call.sql.includes("status = 'released'")));
assert.ok(releasedPool.calls.findIndex((call) => call.sql.includes('xz_ai_quota_daily') && call.sql.includes('FOR UPDATE')) < releasedPool.calls.findIndex((call) => call.sql.includes('xz_ai_quota_reservations') && call.sql.includes('FOR UPDATE')), 'release must lock daily bucket before reservation');


const releaseFinalizeMismatchPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 1 };
  if (sql.startsWith('UPDATE xz_ai_quota_reservations')) return { rows: [], rowCount: 0 };
  return { rows: [] };
});
await assert.rejects(() => createPostgresQuotaStore(releaseFinalizeMismatchPool).releaseAtomic({
  reservationId: '00000000-0000-4000-8000-000000000001', reason: 'upstream_failed'
}), /changed before release/);
assert.equal(releaseFinalizeMismatchPool.calls.at(-1).sql, 'ROLLBACK', 'release counter update must roll back if reservation finalization affects no row');

const failedPool = makePool((sql) => {
  if (sql.startsWith('SELECT request_count')) throw new Error('simulated database outage');
  return { rows: [] };
});
await assert.rejects(() => createPostgresQuotaStore(failedPool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000002', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}));
assert.equal(failedPool.calls.at(-1).sql, 'ROLLBACK');
assert.equal(failedPool.released, 1);

const invalidLimitsPool = makePool((sql) => sql.startsWith('SELECT request_count') ? ({ rows: [{ request_count: 0, used_tokens: 0, pending_tokens: 0 }] }) : ({ rows: [] }));
await assert.rejects(() => createPostgresQuotaStore(invalidLimitsPool).reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000003', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 0 }
}), /Quota limits are invalid/);
assert.equal(invalidLimitsPool.calls.length, 0, 'invalid quota limits must be rejected before opening a transaction');
assert.equal(invalidLimitsPool.calls.length, 0, 'invalid quota limits must be rejected before opening a transaction');

// A failed COMMIT must trigger a best-effort rollback and always release the client.
let commitFailureReleased = 0;
const commitFailureCalls = [];
const commitFailurePool = {
  async connect() {
    return {
      async query(sql) {
        commitFailureCalls.push(sql);
        if (sql === 'COMMIT') throw new Error('simulated commit failure');
        return { rows: [{ request_count: 0, used_tokens: 0, pending_tokens: 0 }] };
      },
      release() { commitFailureReleased += 1; }
    };
  }
};
await assert.rejects(() => createPostgresQuotaStore(commitFailurePool).reserveAtomic({
  principalId: 'merchant-commit-fail', requestId: 'request_commit_fail_001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /simulated commit failure/);
assert.equal(commitFailureCalls.at(-2), 'COMMIT');
assert.equal(commitFailureCalls.at(-1), 'ROLLBACK');
assert.equal(commitFailureReleased, 1, 'client must be released after commit failure');

// If rollback itself fails, preserve the original query error and still release.
let rollbackFailureReleased = 0;
const rollbackFailurePool = {
  async connect() {
    return {
      async query(sql) {
        if (sql === 'SELECT request_count, used_tokens, pending_tokens FROM xz_ai_quota_daily WHERE principal_id = $1 AND day_key = $2 FOR UPDATE') {
          throw new Error('original quota read failure');
        }
        if (sql === 'ROLLBACK') throw new Error('secondary rollback failure');
        return { rows: [] };
      },
      release() { rollbackFailureReleased += 1; }
    };
  }
};
await assert.rejects(() => createPostgresQuotaStore(rollbackFailurePool).reserveAtomic({
  principalId: 'merchant-rollback-fail', requestId: 'request_rollback_fail_01', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /original quota read failure/);
assert.equal(rollbackFailureReleased, 1, 'client must be released even when rollback fails');

// Pool acquisition failures must propagate without attempting a transaction.
let acquisitionCalls = 0;
const acquisitionFailurePool = {
  async connect() {
    acquisitionCalls += 1;
    throw new Error('simulated pool acquisition failure');
  }
};
await assert.rejects(() => createPostgresQuotaStore(acquisitionFailurePool).reserveAtomic({
  principalId: 'merchant-connect-fail', requestId: 'request_connect_fail_001', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /simulated pool acquisition failure/);
assert.equal(acquisitionCalls, 1, 'failed pool acquisition must not be retried invisibly');



const settledRetryPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, actual_tokens: 250, status: 'settled' }] };
  return { rows: [] };
});
const settledRetryStore = createPostgresQuotaStore(settledRetryPool);
assert.deepEqual(await settledRetryStore.settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 250 }), { settled: true, alreadySettled: true });
assert.deepEqual(await settledRetryStore.settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 251 }), { settled: false, reason: 'settlement_payload_conflict' });
assert.equal(settledRetryPool.calls.some((call) => call.sql.startsWith('UPDATE xz_ai_quota_daily')), false, 'settlement retries must not double-count tokens');

const releasedRetryPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, release_reason: 'upstream_failed', status: 'released' }] };
  return { rows: [] };
});
const releasedRetryStore = createPostgresQuotaStore(releasedRetryPool);
assert.deepEqual(await releasedRetryStore.releaseAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', reason: 'upstream_failed' }), { released: true, alreadyReleased: true });
assert.deepEqual(await releasedRetryStore.releaseAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', reason: 'client_cancelled' }), { released: false, reason: 'release_payload_conflict' });
assert.equal(releasedRetryPool.calls.some((call) => call.sql.startsWith('UPDATE xz_ai_quota_daily')), false, 'release retries must not decrement counters twice');


let invalidConnects = 0;
const validationPool = { async connect() { invalidConnects += 1; throw new Error('must not connect'); } };
const validationStore = createPostgresQuotaStore(validationPool);
await assert.rejects(() => validationStore.reserveAtomic({
  principalId: 'merchant-1', requestId: 'request_000000000004', dayKey: '2026-02-30',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /day key/);
await assert.rejects(() => validationStore.reserveAtomic({
  principalId: 'merchant-1', requestId: 'short', dayKey: '2026-11-29',
  model: 'qwen3.7-plus', maxTokens: 100, limits: { dailyRequests: 20, dailyTokens: 12000 }
}), /request ID/);
await assert.rejects(() => validationStore.settleAtomic({ reservationId: 'not-a-uuid', actualTokens: 10 }), /UUID/);
await assert.rejects(() => validationStore.settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: -1 }), /actual token/);
await assert.rejects(() => validationStore.releaseAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', reason: '' }), /release reason/);
assert.equal(invalidConnects, 0, 'invalid direct adapter inputs must be rejected before opening a database connection');


// A missing daily bucket or underflowing counters must prevent finalizing a reservation.
const missingSettleBucketPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 0 };
  return { rows: [] };
});
await assert.rejects(
  () => createPostgresQuotaStore(missingSettleBucketPool).settleAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', actualTokens: 250 }),
  /Quota bucket is missing or its counters cannot safely settle/
);
assert.equal(missingSettleBucketPool.calls.some((call) => call.sql.includes("status = 'settled'")), false, 'settlement must not finalize when daily counters were not updated');
assert.equal(missingSettleBucketPool.calls.at(-1).sql, 'ROLLBACK');

const underflowReleaseBucketPool = makePool((sql) => {
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && !sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29' }] };
  if (sql.includes('FROM xz_ai_quota_reservations WHERE id') && sql.includes('FOR UPDATE')) return { rows: [{ principal_id: 'merchant-1', day_key: '2026-11-29', reserved_tokens: 400, status: 'pending' }] };
  if (sql.startsWith('UPDATE xz_ai_quota_daily')) return { rows: [], rowCount: 0 };
  return { rows: [] };
});
await assert.rejects(
  () => createPostgresQuotaStore(underflowReleaseBucketPool).releaseAtomic({ reservationId: '00000000-0000-4000-8000-000000000001', reason: 'upstream_failed' }),
  /Quota bucket is missing or its counters cannot safely release/
);
assert.equal(underflowReleaseBucketPool.calls.some((call) => call.sql.includes("status = 'released'")), false, 'release must not finalize when counters would underflow');
assert.equal(underflowReleaseBucketPool.calls.at(-1).sql, 'ROLLBACK');

assert.throws(() => createPostgresQuotaStore({}), /Pool-compatible/);
console.log('PostgreSQL quota store adapter contract tests passed');
