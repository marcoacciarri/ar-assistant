import { useQuery, useQueryClient } from "@tanstack/react-query";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth";
import { transcriptQueryOptions } from "../sessions-history";

type Line = { role: "user" | "assistant"; text: string };

function SpokenLine({ by, text, interim = false }: { by: Line["role"]; text: string; interim?: boolean }) {
  return (
    <p className={`line ${by}${interim ? " interim" : ""}`}>
      <span className="who">{by === "user" ? "You" : "Assistant"}</span>
      {text}
    </p>
  );
}

type Props = {
  sessionId: string;
  /** Lines of this visit, as they happen, from the live connection. */
  live: Line[];
  /** What the person is saying right now, before the sentence is finished. */
  interim: string | null;
  /** Changes when a turn finishes: the saved copy is then fetched again so this device's copy is current. */
  finishedTurn: unknown;
  /** Shown while nothing has been said yet. */
  hint: string;
};

/**
 * The conversation: what was said before this screen was opened (from the server's
 * record, or the copy of it kept on this device), then this visit's lines as they
 * happen. Memoised, because its parent re-renders with every microphone level reading.
 */
export const Transcript = memo(function Transcript({ sessionId, live, interim, finishedTurn, hint }: Props) {
  const { tenantId } = useAuth();
  const queryClient = useQueryClient();
  const saved = useQuery(transcriptQueryOptions(tenantId, sessionId));

  // "Earlier" is whatever the saved record held when this screen first had a settled
  // answer (fetched, or the device's copy if there is no signal). Lines saved after that
  // are this visit's own and already shown live; showing them from both would double them.
  // Decided by which lines, not by comparing the server's clock with the phone's.
  const [earlierIds, setEarlierIds] = useState<ReadonlySet<string> | null>(null);
  if (!earlierIds && saved.data && saved.fetchStatus !== "fetching") setEarlierIds(new Set(saved.data.map((line) => line.id)));
  const earlier = saved.data?.filter((line) => !earlierIds || earlierIds.has(line.id)) ?? [];

  useEffect(() => {
    if (finishedTurn) void queryClient.invalidateQueries({ queryKey: transcriptQueryOptions(tenantId, sessionId).queryKey });
  }, [finishedTurn, queryClient, tenantId, sessionId]);

  // Keep the newest line in view without the person touching the screen.
  const bottom = useRef<HTMLDivElement>(null);
  const spoken = earlier.length + live.length + (interim?.length ?? 0);
  useEffect(() => {
    if (spoken > 0) bottom.current?.scrollIntoView({ block: "end" });
  }, [spoken]);
  // The step card and the camera shrink the conversation box: keep the newest line in view then too.
  const box = useCallback((element: HTMLDivElement | null) => {
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => bottom.current?.scrollIntoView({ block: "end" }));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className="transcript" aria-live="polite" ref={box}>
      {spoken === 0 && <p className="lead">{hint}</p>}
      {earlier.map((line) => (
        <SpokenLine key={line.id} by={line.role} text={line.text} />
      ))}
      {live.map((line, i) => (
        <SpokenLine key={i} by={line.role} text={line.text} />
      ))}
      {interim && <SpokenLine by="user" text={interim} interim />}
      <div ref={bottom} />
    </div>
  );
});
