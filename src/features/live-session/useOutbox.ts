import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { MAX_TYPED_CHARS } from "../../../contracts";
import { readOutbox, writeOutbox } from "../../shared/lib/device-data";

type SavedQuestion = { id: string; text: string; at: number };

/** Read from this device's storage, which is also where it is kept: no second copy in the offline cache. */
const outboxQueryOptions = (sessionId: string) =>
  queryOptions({
    queryKey: ["outbox", sessionId],
    queryFn: () => readOutbox<SavedQuestion>(sessionId),
    staleTime: Infinity,
    networkMode: "always",
    meta: { persist: false },
  });

/**
 * Questions asked while the assistant could not be reached, kept on this device until
 * the person asks them (or drops them) once there is a connection again. Nothing is
 * sent by itself: a phrase misheard offline should not turn into a question nobody asked.
 */
export function useOutbox(sessionId: string) {
  const queryClient = useQueryClient();
  const options = outboxQueryOptions(sessionId);
  const { data: items = [] } = useQuery(options);

  const change = useCallback(
    async (edit: (now: SavedQuestion[]) => SavedQuestion[]) => {
      const { queryKey } = outboxQueryOptions(sessionId);
      // Wait for what is already saved, so a question asked in the first moment is added to it, not swapped for it.
      const next = edit(await queryClient.ensureQueryData(outboxQueryOptions(sessionId)));
      queryClient.setQueryData(queryKey, next);
      await writeOutbox(sessionId, next);
    },
    [queryClient, sessionId],
  );
  const add = useCallback(
    (text: string) => void change((now) => [...now, { id: crypto.randomUUID(), text: text.slice(0, MAX_TYPED_CHARS), at: Date.now() }].slice(-20)),
    [change],
  );
  const remove = useCallback((id: string) => void change((now) => now.filter((item) => item.id !== id)), [change]);
  return { items, add, remove };
}
