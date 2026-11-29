import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
assert.match(source, /import \{ adaptMerchantAiScript \} from '\.\/merchant-ai-script-adapter\.js';/);
assert.match(source, /id="xzw-ai-script-json"/);
assert.match(source, /id="xzw-apply-ai-script"/);
assert.match(source, /adaptMerchantAiScript\(JSON\.parse\(raw\)\)/);
assert.match(source, /activeAiShotPlan = adapted\.shotPlan/);
assert.match(source, /\$\('xzw-narration'\)\.value = adapted\.narration/);
assert.match(source, /\$\('xzw-captions'\)\.value = adapted\.captions\.join/);
assert.match(source, /const shotPlan = roleOptions\(\)/);
assert.match(source, /plannedDuration: Number\(assignedShot\?\.durationSeconds\) \|\| perShot/);
assert.match(source, /activeAiShotPlan = null/);
console.log('Merchant AI workflow integration contract tests passed');
