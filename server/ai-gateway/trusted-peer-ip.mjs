import { isIP } from 'node:net';

/**
 * Resolve the TCP peer address only. Forwarding headers are intentionally not
 * accepted here: an HTTP adapter must not let callers choose the OTP rate-limit IP.
 * If deployed behind a proxy, the proxy peer must be handled by a separately
 * audited adapter with an explicit proxy allowlist and header parsing policy.
 */
export function getTrustedPeerIp({ socket } = {}) {
  const address = socket?.remoteAddress;
  if (typeof address !== 'string') return null;
  const normalized = address.startsWith('::ffff:') ? address.slice(7) : address;
  return isIP(normalized) ? normalized.toLowerCase() : null;
}
