import assert from 'node:assert/strict';
import { createTranscriptionCancellation } from '../src/transcription-cancellation.js';

const session = createTranscriptionCancellation();
assert.equal(session.isCancelled(), false);
session.cancel();
assert.equal(session.isCancelled(), true);
session.reset();
assert.equal(session.isCancelled(), false);
session.cancel();
session.cancel();
assert.equal(session.isCancelled(), true);
console.log('Transcription cancellation tests passed.');
