import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../server/ai-gateway/operations/pending-reservations.sql', import.meta.url), 'utf8');
assert.match(sql, /READ-ONLY quota reconciliation report/i);
assert.match(sql, /FULL OUTER JOIN reservation_totals AS t/i, 'reconciliation must detect reservations without a daily bucket as well as orphan daily buckets');
assert.match(sql, /daily_bucket_exists/);
assert.match(sql, /LEFT JOIN xz_ai_quota_daily AS d/i, 'stale pending report must retain reservations whose daily bucket is missing');
assert.match(sql, /r\.created_at < \$1/, 'stale pending report must keep its operator-supplied age cutoff');
assert.match(sql, /d\.principal_id IS NULL/);
assert.match(sql, /t\.principal_id IS NULL/);
assert.match(sql, /expected_request_count/);
assert.match(sql, /expected_used_tokens/);
assert.match(sql, /expected_pending_tokens/);
assert.match(sql, /integrity_issue/);
assert.match(sql, /r\\.status IS NULL/i, 'state audit must detect NULL statuses instead of silently filtering them out');
assert.doesNotMatch(sql, /\b(?:INSERT|UPDATE|DELETE|ALTER|DROP|TRUNCATE)\s+(?:INTO\s+)?xz_ai_quota_/i, 'reconciliation report must not mutate quota tables');
console.log('Quota reconciliation SQL contract tests passed');
