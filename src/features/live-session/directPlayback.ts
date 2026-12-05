/**
 * Play the assistant's voice straight to the loudspeaker.
 *
 * The voice library normally sends reply audio through a hidden <audio> element (so an
 * app can pick an output device, which this one does not offer) and rebuilds that element
 * for every reply. On an iPhone with the microphone live this was reported as a constant
 * glitching sound and slowed-down words, and the microphone heard the assistant well
 * enough to transcribe it as the user ("Hold the", 2026-12-05). The library falls back to
 * the audio engine's own output when it cannot build that element, so refuse to build it.
 * There is no public option for this in agents 0.34.
 */
export function installDirectPlayback() {
  if (typeof AudioContext === "undefined") return;
  AudioContext.prototype.createMediaStreamDestination = function () {
    throw new Error("Direct playback: the <audio> element output is switched off on purpose.");
  };
}
