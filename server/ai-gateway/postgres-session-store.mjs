function assertPool(pool) {
  if (!pool || typeof pool.query !== 'function') throw new Error('A PostgreSQL Pool-compatible connection is required');
}

/** Durable session revocation adapter. It never creates a connection or runs migrations. */
export function createPostgresSessionStore(pool) {
  assertPool(pool);
  return {
    async isRevoked(sessionId) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(sessionId)) throw new Error('Invalid session ID');
      const result = await pool.query(
        'SELECT 1 FROM xz_merchant_session_revocations WHERE session_id = $1 AND expires_at > NOW()',
        [sessionId]
      );
      return Boolean(result.rows?.length);
    },
    async revoke(sessionId, expiresAt) {
      if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(sessionId)) throw new Error('Invalid session ID');
      if (!Number.isInteger(expiresAt) || expiresAt <= 0) throw new Error('Invalid session expiry');
      await pool.query(
        'INSERT INTO xz_merchant_session_revocations (session_id, expires_at) VALUES ($1, TO_TIMESTAMP($2)) ON CONFLICT (session_id) DO UPDATE SET expires_at = GREATEST(xz_merchant_session_revocations.expires_at, EXCLUDED.expires_at)',
        [sessionId, expiresAt]
      );
    }
  };
}
