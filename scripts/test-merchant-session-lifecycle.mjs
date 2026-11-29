import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createMerchantSession } from '../server/ai-gateway/session-auth.mjs';
import { revokeMerchantSession, verifyMerchantSessionWithStore } from '../server/ai-gateway/session-lifecycle.mjs';

const secret = randomBytes(32).toString('hex');
const issued = createMerchantSession({ principalId: 'merchant-session-lifecycle', secret, nowSeconds: 1_800_000_000 });
const revoked = new Set();
const store = {
  async isRevoked(id) { return revoked.has(id); },
  async revoke(id, expiresAt) { assert.ok(expiresAt > 1_800_000_000); revoked.add(id); }
};
const options = { secret, nowSeconds: 1_800_000_000 };
const valid = await verifyMerchantSessionWithStore({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, sessionStore: store, sessionOptions: options });
assert.equal(valid.authenticated, true);
assert.equal((await verifyMerchantSessionWithStore({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, sessionOptions: options })).reason, 'session_store_unavailable');
const logout = await revokeMerchantSession({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, sessionStore: store, sessionOptions: options });
assert.equal(logout.success, true);
assert.match(logout.clearCookie, /Max-Age=0/);
assert.equal((await verifyMerchantSessionWithStore({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, sessionStore: store, sessionOptions: options })).reason, 'session_revoked');
const badCsrf = await revokeMerchantSession({ cookieHeader: issued.cookie, csrfToken: 'wrong', sessionStore: store, sessionOptions: options });
assert.equal(badCsrf.statusCode, 401);
const unavailable = await revokeMerchantSession({ cookieHeader: issued.cookie, csrfToken: issued.csrfToken, sessionStore: { async isRevoked() { throw new Error('db down'); } }, sessionOptions: options });
assert.equal(unavailable.statusCode, 503);
console.log('Merchant session lifecycle tests passed');
