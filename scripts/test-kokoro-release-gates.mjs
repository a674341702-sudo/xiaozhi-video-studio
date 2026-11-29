import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('../public/tts-models/manifest.json', import.meta.url), 'utf8'));
const workflow = readFileSync(new URL('../src/auto-workflow.js', import.meta.url), 'utf8');
const lab = readFileSync(new URL('../public/tts-lab/index.html', import.meta.url), 'utf8');

assert.equal(manifest.status, 'not-ready', 'TTS model assets must remain gated until license, hosting and device checks pass');
assert.deepEqual(manifest.assets, [], 'Unapproved model assets must not be distributed');
assert.equal(pkg.dependencies?.['@uzen/kokoro-js'], undefined, 'Kokoro must not enter the production dependency graph before offline validation');
assert.equal(pkg.devDependencies?.['@uzen/kokoro-js'], undefined, 'Do not add unverified Kokoro runtime as a development dependency');
assert.equal(lock.packages?.['node_modules/@uzen/kokoro-js'], undefined, 'Lockfile must not pull Kokoro into the app before validation');
assert.match(workflow, /id="xzw-ai-voice" type="button" disabled/, 'Commercial AI voice action must remain disabled');
assert.match(workflow, /仅限非商业用途|仅限非商业/, 'The Matcha licensing restriction must remain visible');
assert.ok(!/https?:\/\/(?:huggingface\.co|cdn\.jsdelivr\.net|hf\.co)/i.test(lab), 'TTS lab must not reference overseas model/CDN runtime URLs');
assert.ok(!/fetch\s*\(|XMLHttpRequest/i.test(lab), 'TTS lab must not silently fetch model assets');

console.log('Kokoro/Chinese TTS release gates passed: no unapproved model assets or runtime dependency are shipped.');
