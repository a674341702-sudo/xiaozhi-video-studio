import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPostgresOtpRateLimitStore } from '../server/ai-gateway/postgres-otp-rate-limit-store.mjs';

const phoneKey = randomBytes(32).toString('hex');
const ipKey = randomBytes(32).toString('hex');
const calls = [];
let released = 0;
const client = {
  async query(sql, params) {
    calls.push({ sql, params });
    if (sql.startsWith('INSERT')) return { rows: [{ attempts: 1 }] };
    return { rows: [] };
  },
  release() { released += 1; }
};
const store = createPostgresOtpRateLimitStore({ async connect() { return client; } });
assert.deepEqual(await store.consumeAttemptAtomic({
  phoneKey, challengeId: 'challenge_123456789012', ipKey, nowSeconds: 1_800_000_000
}), { allowed: true });
assert.equal(calls[0].sql, 'BEGIN');
assert.equal(calls.filter(x => x.sql.startsWith('INSERT')).length, 3);
assert.equal(calls.at(-1).sql, 'COMMIT');
assert.equal(released, 1);
assert.match(calls.find(x => x.sql.startsWith('INSERT')).sql, /ON CONFLICT/);
assert.equal(calls.find(x => x.sql.startsWith('INSERT')).params[0], `phone:${phoneKey}`);
assert.ok(calls.find(x => x.sql.startsWith('INSERT')).params[1] === 1_800_000_000);
const insertCalls = calls.filter(x => x.sql.startsWith('INSERT'));
assert.deepEqual(insertCalls.map(x => x.params[0]), [
  `phone:${phoneKey}`,
  `challenge:${(await import('node:crypto')).createHash('sha256').update('challenge_123456789012').digest('hex')}`,
  `ip:${ipKey}`
]);
assert.ok(insertCalls.every(x => !x.params[0].includes('challenge_123456789012')), 'raw challenge ID must never be stored');
assert.ok(insertCalls.every(x => x.sql.includes("INTERVAL '10 minutes'")), 'each bucket must use the ten-minute window');
assert.ok(insertCalls.every(x => x.sql.includes('attempts + 1')), 'active windows must increment atomically');
assert.ok(insertCalls.every(x => x.sql.includes('attempts = CASE')), 'expired windows must reset their counter');
assert.ok(insertCalls.every(x => x.sql.includes('RETURNING attempts')), 'the database must return the atomic counter value');

for (const [blockedKey, blockedCount] of [
  [`phone:${phoneKey}`, 6],
  [`challenge:${(await import('node:crypto')).createHash('sha256').update('challenge_123456789012').digest('hex')}`, 6],
  [`ip:${ipKey}`, 21]
]) {
  const perBucket = createPostgresOtpRateLimitStore({ async connect() {
    return {
      async query(sql, params) {
        if (sql.startsWith('INSERT')) return { rows: [{ attempts: params[0] === blockedKey ? blockedCount : 1 }] };
        return { rows: [] };
      },
      release() {}
    };
  } });
  assert.deepEqual(await perBucket.consumeAttemptAtomic({
    phoneKey, challengeId: 'challenge_123456789012', ipKey, nowSeconds: 1_800_000_000
  }), { allowed: false }, `must enforce independent limit for ${blockedKey.split(':')[0]}`);
}



const deniedClient = {
  async query(sql) {
    if (sql.startsWith('INSERT')) return { rows: [{ attempts: 6 }] };
    return { rows: [] };
  },
  release() {}
};
const denied = await createPostgresOtpRateLimitStore({ async connect() { return deniedClient; } }).consumeAttemptAtomic({
  phoneKey, challengeId: 'challenge_123456789012', ipKey, nowSeconds: 1_800_000_000
});
assert.deepEqual(denied, { allowed: false });
await assert.rejects(() => store.consumeAttemptAtomic({ phoneKey: 'bad', challengeId: 'challenge_123456789012' }), /Invalid OTP rate-limit input/);
await assert.rejects(() => store.consumeAttemptAtomic({ phoneKey, challengeId: 'challenge_123456789012' }), /Invalid OTP rate-limit input/, 'missing trusted IP digest must fail closed');
assert.throws(() => createPostgresOtpRateLimitStore({}), /Pool-compatible/);

let rolledBack = false, releasedAfterError = false;
const broken = createPostgresOtpRateLimitStore({ async connect() {
  return {
    async query(sql) { if (sql === 'BEGIN') return { rows: [] }; if (sql === 'ROLLBACK') rolledBack = true; throw new Error('database unavailable'); },
    release() { releasedAfterError = true; }
  };
} });
await assert.rejects(() => broken.consumeAttemptAtomic({
  phoneKey, challengeId: 'challenge_123456789012', ipKey, nowSeconds: 1_800_000_000
}), /database unavailable/);
assert.equal(rolledBack, true);
assert.equal(releasedAfterError, true);

const partialCalls = [];
let partialRollback = false, partialRelease = false;
const partialFailure = createPostgresOtpRateLimitStore({ async connect() {
  return {
    async query(sql, params) {
      partialCalls.push({ sql, params });
      if (sql === 'ROLLBACK') partialRollback = true;
      if (sql.startsWith('INSERT') && partialCalls.filter(x => x.sql.startsWith('INSERT')).length === 3) {
        throw new Error('third bucket write failed');
      }
      return { rows: [{ attempts: 1 }] };
    },
    release() { partialRelease = true; }
  };
} });
await assert.rejects(() => partialFailure.consumeAttemptAtomic({
  phoneKey, challengeId: 'challenge_123456789012', ipKey, nowSeconds: 1_800_000_000
}), /third bucket write failed/);
assert.equal(partialCalls.filter(x => x.sql.startsWith('INSERT')).length, 3);
assert.equal(partialCalls.at(-1).sql, 'ROLLBACK');
assert.equal(partialRollback, true);
assert.equal(partialRelease, true);
console.log('PostgreSQL OTP rate-limit store contract tests passed');
