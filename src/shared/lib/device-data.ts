import { clear, del, get, set } from "idb-keyval";

/**
 * Everything personal this app keeps in the browser's own storage, in one place, so
 * that "sign out", "delete my account" and "delete this session" can remove all of it:
 *
 * - the offline copy of what was last loaded (see offline-cache.ts), in IndexedDB;
 * - questions asked with no signal, waiting to be asked ("outbox"), in IndexedDB;
 * - which step a plan was moved to with no signal, waiting to be sent, in localStorage.
 *
 * Not personal, and so left alone: the downloaded speech model and the app's own files.
 */
const outboxKey = (sessionId: string) => `outbox:${sessionId}`;
const PROGRESS_PREFIX = "plan-progress:";
const progressKey = (sessionId: string) => PROGRESS_PREFIX + sessionId;

/** Storage can be refused (private browsing, full disk): the app then simply keeps nothing. */
function local<T>(run: (storage: Storage) => T): T | null {
  try {
    return run(localStorage);
  } catch {
    return null;
  }
}

export const readOutbox = <T>(sessionId: string) =>
  get<T[]>(outboxKey(sessionId))
    .then((saved) => saved ?? [])
    .catch((): T[] => []);
export const writeOutbox = <T>(sessionId: string, items: T[]) =>
  (items.length ? set(outboxKey(sessionId), items) : del(outboxKey(sessionId))).catch(() => {});

export const readPendingProgress = (sessionId: string) => local((s) => s.getItem(progressKey(sessionId)));
export const writePendingProgress = (sessionId: string, value: string) => void local((s) => s.setItem(progressKey(sessionId), value));
export const forgetPendingProgress = (sessionId: string) => void local((s) => s.removeItem(progressKey(sessionId)));

/** One session's leftovers on this device. */
export async function forgetSessionOnDevice(sessionId: string) {
  forgetPendingProgress(sessionId);
  await del(outboxKey(sessionId)).catch(() => {});
}

/** Everything personal on this device, for sign-out and account deletion. */
export async function forgetDevice() {
  local((s) => {
    for (const key of Object.keys(s)) if (key.startsWith(PROGRESS_PREFIX)) s.removeItem(key);
  });
  await clear().catch(() => {});
}
