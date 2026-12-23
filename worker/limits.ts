/**
 * How much of the AI one account may use per UTC day. Set for a deployment with
 * `npm run cf:setup -- --daily-minutes=… --daily-answers=…`; "none" means no limit.
 */
export type LimitVars = { DAILY_VOICE_MINUTES?: string; DAILY_ANSWERS?: string };

const DEFAULT_VOICE_MINUTES = 10;
const DEFAULT_ANSWERS = 50;

/** null: no limit. Anything that is not a whole number or "none" gets the default: a typing mistake must not lift the limit. */
function read(value: string | undefined, fallback: number): number | null {
  const text = value?.trim() ?? "";
  if (text === "none") return null;
  return /^[1-9]\d{0,5}$/.test(text) ? Number(text) : fallback;
}

export function dailyLimits(env: LimitVars) {
  const minutes = read(env.DAILY_VOICE_MINUTES, DEFAULT_VOICE_MINUTES);
  return { voiceSeconds: minutes === null ? null : minutes * 60, answers: read(env.DAILY_ANSWERS, DEFAULT_ANSWERS) };
}
