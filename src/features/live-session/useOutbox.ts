import { MAX_TYPED_CHARS } from "../../../contracts";
import { del, get, set } from "idb-keyval";
import { useCallback, useEffect, useState } from "react";

export type SavedQuestion = { id: string; text: string; at: number };

const key = (sessionId: string) => `outbox:${sessionId}`;

/**
 * Questions asked while the assistant could not be reached, kept on this device until
 * the person asks them (or drops them) once there is a connection again. Nothing is
 * sent by itself: a phrase misheard offline should not turn into a question nobody asked.
 */
export function useOutbox(sessionId: string) {
  const [items, setItems] = useState<SavedQuestion[]>([]);
  useEffect(() => {
    let current = true;
    void get<SavedQuestion[]>(key(sessionId))
      .catch(() => undefined)
      .then((saved) => current && saved && setItems(saved));
    return () => {
      current = false;
    };
  }, [sessionId]);

  const store = useCallback(
    (next: SavedQuestion[]) => {
      void (next.length ? set(key(sessionId), next) : del(key(sessionId))).catch(() => {});
      return next;
    },
    [sessionId],
  );
  const add = useCallback(
    (text: string) => setItems((now) => store([...now, { id: crypto.randomUUID(), text: text.slice(0, MAX_TYPED_CHARS), at: Date.now() }].slice(-20))),
    [store],
  );
  const remove = useCallback((id: string) => setItems((now) => store(now.filter((item) => item.id !== id))), [store]);
  return { items, add, remove };
}
