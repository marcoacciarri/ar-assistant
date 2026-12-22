import { useCallback, useEffect, useRef, useState } from "react";

/** Longest side of the photo sent to the AI. Enough to read a label; larger costs the same but uploads slower. */
const PHOTO_MAX_SIDE = 1280;
const PHOTO_QUALITY = 0.8;

type CameraState = "off" | "starting" | "on" | "denied" | "unavailable";

/**
 * The camera for one session: the back camera, shown to the person in a preview, and
 * photographed only when the server asks (once per question). Nothing is recorded.
 * It never switches itself on: start() is called by the person's tap, or by their spoken
 * "camera on" once they have agreed to the camera being used.
 */
export function useCamera() {
  const [state, setState] = useState<CameraState>("off");
  const stream = useRef<MediaStream | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  // Each start gets a number; a stop (or leaving the screen) makes earlier numbers stale.
  // The browser's permission prompt can stay open for a long time: a camera that arrives
  // after the person has moved on must be switched straight off, not left on unseen.
  const run = useRef(0);

  const stop = useCallback(() => {
    run.current++;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
    setState((current) => (current === "on" || current === "starting" ? "off" : current));
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setState("unavailable");
    stop();
    const mine = run.current;
    setState("starting");
    try {
      const media = await navigator.mediaDevices.getUserMedia({
        audio: false,
        // "ideal": a laptop with only a front camera still works.
        video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      if (run.current !== mine) return media.getTracks().forEach((track) => track.stop());
      stream.current = media;
      // The phone, another app or the browser can take the camera away at any time.
      media.getVideoTracks()[0]?.addEventListener("ended", stop);
      if (video.current) video.current.srcObject = media;
      setState("on");
    } catch (error) {
      if (run.current !== mine) return;
      const name = error instanceof DOMException ? error.name : "";
      setState(name === "NotAllowedError" || name === "SecurityError" ? "denied" : "unavailable");
    }
  }, [stop]);

  /** Attach the preview. A callback ref, because the <video> only exists while the camera is on. */
  const preview = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (element && stream.current) element.srcObject = stream.current;
  }, []);

  /** One JPEG of what the camera sees now, as base64, or null if there is no picture to take. */
  const takePhoto = useCallback((): string | null => {
    const element = video.current;
    if (!element || !stream.current || element.videoWidth === 0) return null;
    const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(element.videoWidth, element.videoHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(element.videoWidth * scale);
    canvas.height = Math.round(element.videoHeight * scale);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.drawImage(element, 0, 0, canvas.width, canvas.height);
    const base64 = canvas.toDataURL("image/jpeg", PHOTO_QUALITY).split(",")[1];
    return base64 || null;
  }, []);

  // Leaving the screen switches the camera off: it must never stay on unseen.
  useEffect(() => stop, [stop]);

  return { state, start, stop, preview, takePhoto };
}
