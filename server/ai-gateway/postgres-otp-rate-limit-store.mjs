import { createHash } from 'node:crypto';

const WINDOW_SECONDS = 600;
const LIMITS = { phone: 5, challenge: 5, ip: 20 };

function validDigest(value) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
}

export function createPostgresOtpRateLimitStore(pool) {
  if (!pool || typeof pool.connect !== 'function') throw new Error('A PostgreSQL Pool-compatible connection is required');
  return {
    async consumeAttemptAtomic({ phoneKey, challengeId, ipKey, nowSeconds = Math.floor(Date.now() / 1000) } = {}) {
      if (!validDigest(phoneKey) || typeof challengeId !== 'string' ||
          !/^[A-Za-z0-9_-]{16,160}$/.test(challengeId) ||
          (ipKey !== null && ipKey !== undefined && !validDigest(ipKey)) ||
          !Number.isSafeInteger(nowSeconds) || nowSeconds < 0) {
        throw new Error('Invalid OTP rate-limit input');
      }
      const buckets = [
        { key: `phone:${phoneKey}`, limit: LIMITS.phone },
        { key: `challenge:${createHash('sha256').update(challengeId).digest('hex')}`, limit: LIMITS.challenge }
      ];
      if (ipKey) buckets.push({ key: `ip:${ipKey}`, limit: LIMITS.ip });

      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        let allowed = true;
        for (const bucket of buckets) {
          const result = await client.query(
            `INSERT INTO xz_merchant_otp_attempt_windows (bucket_key, window_started_at, attempts)
             VALUES ($1, TO_TIMESTAMP($2), 1)
             ON CONFLICT (bucket_key) DO UPDATE SET
               window_started_at = CASE
                 WHEN xz_merchant_otp_attempt_windows.window_started_at <= TO_TIMESTAMP($2) - INTERVAL '10 minutes'
                 THEN TO_TIMESTAMP($2)
                 ELSE xz_merchant_otp_attempt_windows.window_started_at END,
               attempts = CASE
                 WHEN xz_merchant_otp_attempt_windows.window_started_at <= TO_TIMESTAMP($2) - INTERVAL '10 minutes'
                 THEN 1
                 ELSE xz_merchant_otp_attempt_windows.attempts + 1 END
             RETURNING attempts`,
            [bucket.key, nowSeconds]
          );
          if (!Number.isInteger(result.rows?.[0]?.attempts) || result.rows[0].attempts > bucket.limit) allowed = false;
        }
        await client.query('COMMIT');
        return { allowed };
      } catch (error) {
        try { await client.query('ROLLBACK'); } catch {}
        throw error;
      } finally {
        client.release();
      }
    }
  };
}
