// What has to happen the moment you leave the page (the tab is hidden, closed or reloaded) before your data is saved:
// the player tells how long the video played since it last said so. StoreProvider runs these first and then saves, so
// the last seconds of a visit are in that save. (With two plain 'visibilitychange' listeners the save ran first, as
// StoreProvider's listener was added before the player's, and a short visit lost up to its last 15 seconds.)
const jobs = new Set<() => void>();

/** Run fn when the page is left, right before saving. Returns the way to stop. */
export function beforeLeave(fn: () => void): () => void {
  jobs.add(fn);
  return () => void jobs.delete(fn);
}

/** Leaving now: run them all (one that fails doesn't stop the others, or the save after them). */
export function leaving(): void {
  for (const fn of [...jobs]) {
    try {
      fn();
    } catch {
      /* the save still happens */
    }
  }
}
