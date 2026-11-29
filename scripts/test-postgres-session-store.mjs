import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createPostgresSessionStore } from '../server/ai-gateway/postgres-session-store.mjs';

const sessionId = randomBytes(24).toString('base64url');
const calls = [];
const pool = {
  async query(sql, params) {
    calls.push({ sql, params });
    if (sql.startsWith('SELECT 1')) return { rows: [{ '?column?': 1 }] };
    return { rows: [] };
  }
};
const store = createPostgresSessionStore(pool);
assert.equal(await store.isRevoked(sessionId), true);
assert.equal(calls[0].params[0], sessionId);
assert.match(calls[0].sql, /expires_at > NOW\(\)/);
await store.revoke(sessionId, 1_800_000_000);
assert.equal(calls[1].params[0], sessionId);
assert.equal(calls[1].params[1], 1_800_000_000);
assert.match(calls[1].sql, /ON CONFLICT \(session_id\)/);
assert.match(calls[1].sql, /GREATEST/);
await assert.rejects(() => store.isRevoked('bad-id'), /Invalid session ID/);
await assert.rejects(() => store.revoke('bad-id', 1_800_000_000), /Invalid session ID/);
await assert.rejects(() => store.revoke(sessionId, 0), /Invalid session expiry/);
assert.throws(() => createPostgresSessionStore({}), /Pool-compatible/);
console.log('PostgreSQL merchant session store contract tests passed');
