import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const sql = await readFile(new URL('../server/ai-gateway/migrations/004_quota_reservation_invariants.sql', import.meta.url), 'utf8');
assert.match(sql, /xz_ai_quota_actual_not_over_reserved/);
assert.match(sql, /actual_tokens IS NULL OR actual_tokens <= reserved_tokens/);
assert.match(sql, /xz_ai_quota_reservation_state_fields/);
assert.match(sql, /status = 'pending'[\s\S]*actual_tokens IS NULL[\s\S]*release_reason IS NULL[\s\S]*finalized_at IS NULL/);
assert.match(sql, /status = 'settled'[\s\S]*actual_tokens IS NOT NULL[\s\S]*finalized_at IS NOT NULL/);
assert.match(sql, /status = 'released'[\s\S]*release_reason IS NOT NULL[\s\S]*finalized_at IS NOT NULL/);
assert.match(sql, /pg_constraint/);
console.log('Quota reservation database invariant migration contract tests passed');
