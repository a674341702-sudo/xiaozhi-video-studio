import assert from 'node:assert/strict';
import { ownsActiveProjectPointer } from '../src/project-save-ownership.js';

assert.equal(ownsActiveProjectPointer({
  targetProjectId: 'project-a',
  activeProjectId: 'project-a',
  targetGeneration: 4,
  currentGeneration: 4
}), true, 'the current project session may update its active pointer');

assert.equal(ownsActiveProjectPointer({
  targetProjectId: 'project-a',
  activeProjectId: 'project-b',
  targetGeneration: 4,
  currentGeneration: 4
}), false, 'a save for another project must not move the active pointer');

assert.equal(ownsActiveProjectPointer({
  targetProjectId: 'project-a',
  activeProjectId: 'project-a',
  targetGeneration: 4,
  currentGeneration: 5
}), false, 'a stale save from an earlier session must not move the active pointer');

assert.equal(ownsActiveProjectPointer({
  targetProjectId: 'project-b',
  activeProjectId: 'project-b',
  targetGeneration: 5,
  currentGeneration: 5
}), true, 'the newest session remains eligible after an older save becomes stale');

console.log('Active project save ownership tests passed.');
