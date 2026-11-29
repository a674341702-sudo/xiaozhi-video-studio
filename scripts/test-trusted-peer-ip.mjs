import assert from 'node:assert/strict';
import { getTrustedPeerIp } from '../server/ai-gateway/trusted-peer-ip.mjs';

assert.equal(getTrustedPeerIp({ socket: { remoteAddress: '203.0.113.8' } }), '203.0.113.8');
assert.equal(getTrustedPeerIp({ socket: { remoteAddress: '::ffff:192.0.2.44' } }), '192.0.2.44');
assert.equal(getTrustedPeerIp({ socket: { remoteAddress: '2001:DB8::1' } }), '2001:db8::1');
assert.equal(getTrustedPeerIp({ socket: { remoteAddress: 'not-an-ip' } }), null);
assert.equal(getTrustedPeerIp({ socket: {} }), null);
assert.equal(getTrustedPeerIp({ headers: { 'x-forwarded-for': '198.51.100.99' } }), null,
  'forwarded headers alone must never be trusted');
assert.equal(getTrustedPeerIp({ socket: { remoteAddress: '127.0.0.1' }, headers: {
  'x-forwarded-for': '198.51.100.99'
} }), '127.0.0.1', 'untrusted forwarding headers must not override the TCP peer');
console.log('Trusted peer IP boundary tests passed');
