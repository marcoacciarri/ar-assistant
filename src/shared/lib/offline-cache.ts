import { onlineManager, type Query } from "@tanstack/react-query";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import { del, get, set } from "idb-keyval";

/**
 * A copy of what the app last loaded (your sessions, their conversations and steps),
 * kept in this browser's own storage so those screens open with no signal. It holds
 * only the signed-in person's data, is removed on sign-out (see device-data.ts), and is
 * ignored once it is a week old. Private-browsing modes that refuse storage simply get no offline copy.
 */
const KEY = "query-cache";
export const OFFLINE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

export const offlinePersister: Persister = {
  persistClient: (client: PersistedClient) => set(KEY, client).catch(() => {}),
  restoreClient: () => get<PersistedClient>(KEY).catch(() => undefined),
  removeClient: () => del(KEY).catch(() => {}),
};

export const persistOptions = {
  persister: offlinePersister,
  maxAge: OFFLINE_MAX_AGE,
  buster: import.meta.env.BUILD_ID,
  dehydrateOptions: {
    // Keep whatever was last loaded, even if a later refresh failed for lack of signal:
    // the library's default would drop it at exactly the moment it is needed. Not kept:
    // queries that say so themselves with `meta: { persist: false }` (momentary states,
    // and things that already have their own place in storage), and the answer "nobody is
    // signed in", which must be asked afresh on every start or a new login would not be noticed.
    shouldDehydrateQuery: (query: Query) =>
      query.state.data !== undefined && query.meta?.persist !== false && !(query.queryKey[0] === "me" && query.state.data === null),
  },
};

/**
 * The data library assumes there is a connection until told otherwise, so an app opened
 * with no signal would try (and fail) to refresh everything. Tell it the truth at start;
 * it follows the browser's online/offline events by itself from then on.
 */
export function startOfflineAwareness() {
  if (typeof navigator !== "undefined" && navigator.onLine === false) onlineManager.setOnline(false);
}
