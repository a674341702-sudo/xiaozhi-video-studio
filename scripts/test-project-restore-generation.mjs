import assert from 'node:assert/strict';
import { createProjectRestoreGeneration } from '../src/project-restore-generation.js';

const restores = createProjectRestoreGeneration();
const oldToken = restores.begin();
assert.equal(restores.isCurrent(oldToken), true);
const newToken = restores.begin();
assert.equal(restores.isCurrent(oldToken), false, 'starting a newer restore invalidates the old one');
assert.equal(restores.isCurrent(newToken), true);
assert.equal(restores.isCurrent(restores.capture()), true);
const cancelledToken = restores.cancel();
assert.equal(restores.isCurrent(newToken), false, 'explicit cancellation invalidates pending restore work');
assert.equal(restores.isCurrent(cancelledToken), true, 'the cancellation generation becomes current');

console.log('Project restore generation tests passed.');
