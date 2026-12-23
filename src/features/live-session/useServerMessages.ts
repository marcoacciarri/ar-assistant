import { useEffect, useRef } from "react";
import { serverMessageSchema, type ServerMessage } from "../../../contracts";

type Handlers = { [Type in ServerMessage["type"]]: (message: Extract<ServerMessage, { type: Type }>) => void };

/**
 * Acts on the app's own messages from the server on the live connection (the voice
 * library handles its own before these). The library hands over only "the latest
 * message"; each one is acted on exactly once, when it arrives, with the handlers as
 * they are at that moment.
 */
export function useServerMessages(latestMessage: unknown, handlers: Handlers) {
  const current = useRef(handlers);
  useEffect(() => {
    current.current = handlers;
  });
  useEffect(() => {
    const parsed = serverMessageSchema.safeParse(latestMessage);
    if (!parsed.success) return;
    const message = parsed.data;
    // One line per kind keeps each handler's argument exactly typed.
    if (message.type === "frame_request") current.current.frame_request(message);
    else if (message.type === "answered_by") current.current.answered_by(message);
    else if (message.type === "plan") current.current.plan(message);
    else if (message.type === "camera_request") current.current.camera_request(message);
    else if (message.type === "end_request") current.current.end_request(message);
    else current.current.limit_reached(message);
  }, [latestMessage]);
}
