/**
 * The speech model that runs on the phone itself: OpenAI's open "Whisper tiny"
 * (English), in the 8-bit build published by the ONNX community on Hugging Face.
 * Small enough for any phone; good enough for short commands and plain questions.
 *
 * Pinned to one exact published version, so what phones download and run is what was
 * tested, not whatever is on that page today. To move to a newer version, change the
 * revision here (the commit id shown on the model's Hugging Face page) and test offline
 * voice on a real phone; phones then fetch the new one the next time it is downloaded.
 *
 * Kept free of imports: the phone's speech worker and the server both read it.
 */
export const SPEECH_MODEL = "onnx-community/whisper-tiny.en";
export const SPEECH_MODEL_REVISION = "794207fec2761281fe63a23a94b7e9f53a4efbc1";
