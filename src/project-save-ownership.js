/**
 * A queued save may persist its captured project record after a project switch,
 * but only the current project session may update the active-project pointer.
 */
export function ownsActiveProjectPointer({
  targetProjectId,
  activeProjectId,
  targetGeneration,
  currentGeneration
} = {}) {
  return targetProjectId === activeProjectId &&
    targetGeneration === currentGeneration;
}
