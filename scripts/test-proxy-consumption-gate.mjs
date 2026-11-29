import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/media-manager.js', import.meta.url), 'utf8');
assert.doesNotMatch(source, /from ['"]\.\/proxy\.js['"]/,
  'media import must not load FFmpeg proxy code before preview consumes proxy media');
assert.doesNotMatch(source, /generateProxy\s*\(/,
  'media import must not generate proxy files that are not used by preview or export');
assert.match(source, /proxy transcoding stays disabled until the preview pipeline/,
  'the intentional capability boundary should remain documented beside media import');
console.log('Proxy consumption gate tests passed.');
