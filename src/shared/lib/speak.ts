/**
 * Reads a sentence aloud with the device's own built-in voice. Used only when the
 * assistant's real voice cannot be (no connection): it needs no network.
 */
export function speak(text: string) {
  if (typeof speechSynthesis === "undefined") return;
  speechSynthesis.cancel(); // a new step replaces whatever was still being read
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en";
  speechSynthesis.speak(utterance);
}
