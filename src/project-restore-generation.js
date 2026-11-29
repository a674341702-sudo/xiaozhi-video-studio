/**
 * Prevent older asynchronous project restores from mutating a newer project.
 */
export function createProjectRestoreGeneration() {
  let generation = 0;
  return {
    begin: () => ++generation,
    capture: () => generation,
    isCurrent: token => token === generation,
    cancel: () => ++generation
  };
}
