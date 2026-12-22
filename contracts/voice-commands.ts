import type { Plan } from "./index";

/**
 * Things a person says that the app acts on directly, without asking the AI model:
 * it is instant, and it cannot be misunderstood into something else. Only short,
 * whole utterances count ("next", "go back"); a longer sentence that merely contains
 * one of these words is an ordinary question for the model.
 *
 * Shared by the server (live sessions) and the page (moving through steps with no signal),
 * so "next" means exactly the same thing in both places.
 */
export type VoiceCommand =
  | { kind: "make-plan" }
  | { kind: "next" }
  | { kind: "back" }
  | { kind: "repeat" }
  | { kind: "go-to"; step: number } // 0-based
  | { kind: "restart" }
  | { kind: "drop-plan" }
  | { kind: "camera"; on: boolean }
  | { kind: "end-session" };

const NUMBER_WORDS = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];

/** "Okay, next step please." → "next step" */
function core(utterance: string) {
  return utterance
    .toLowerCase()
    .replace(/[.,!?;:"]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:(?:ok|okay|right|alright|all right|so|and|now|yes|yeah|yep|great|good|cool|um|uh|hey) )+/, "")
    .replace(/ (?:please|now|then|thanks|thank you)$/, "")
    .replace(/^(?:please|can you|could you|will you) /, "")
    .trim();
}

// Asking for a plan may sit inside a longer sentence: "My tap drips, walk me through fixing it."
const MAKE_PLAN = /\b(?:step[- ]by[- ]step|(?:walk|talk|take|guide) me through|guide me|make (?:me )?a plan|(?:what are|list|give me|show me) the steps)\b/i;

export function parseVoiceCommand(utterance: string, plan: Pick<Plan, "steps"> | null): VoiceCommand | null {
  const said = core(utterance);
  if (!said) return null;

  if (/^(?:end|stop|finish|close) (?:the |this )?session$/.test(said)) return { kind: "end-session" };
  const camera =
    /^(?:turn |switch |put )?(?:the |your )?camera (on|off)$/.exec(said) ?? /^(?:turn|switch|put) (on|off) (?:the |your )?camera$/.exec(said);
  if (camera) return { kind: "camera", on: camera[1] === "on" };

  if (plan) {
    if (/^(?:next|next step|next one|done|that s done|that's done|i m done|i'm done|finished|what s next|what's next|go on|continue|carry on|move on|skip|skip it|skip this|skip (?:this|that) (?:step|one))$/.test(said)) {
      return { kind: "next" };
    }
    if (/^(?:go )?(?:back|previous)(?: a| one)?(?: step)?$|^(?:the )?(?:previous|last) (?:step|one)$/.test(said)) return { kind: "back" };
    if (/^(?:repeat|again|repeat (?:that|it|the step|this step)|say (?:that|it) again|what was that|where (?:am|was) i|which step(?: am i on)?|what step am i on)$/.test(said)) {
      return { kind: "repeat" };
    }
    if (/^(?:start over|start again|from the (?:start|beginning|top)|back to the (?:start|beginning))$/.test(said)) return { kind: "restart" };
    if (/^(?:stop|cancel|forget|drop|clear|remove) the (?:steps|plan)$/.test(said)) return { kind: "drop-plan" };
    const goTo = /^(?:(?:go|back|jump|skip) to |go |to )?step (?:number )?(\d{1,2}|[a-z]+)$/.exec(said);
    if (goTo) {
      const word = goTo[1]!;
      const number = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS.indexOf(word) + 1;
      if (number >= 1 && number <= plan.steps.length) return { kind: "go-to", step: number - 1 };
    }
  }

  return MAKE_PLAN.test(utterance) ? { kind: "make-plan" } : null;
}

/** How a step is read out: "Step 2 of 6. Open the tap to drain it." */
export const speakStep = (plan: Pick<Plan, "steps">, index: number) => `Step ${index + 1} of ${plan.steps.length}. ${plan.steps[index]}`;

export type StepCommand = Extract<VoiceCommand, { kind: "next" | "back" | "repeat" | "go-to" | "restart" }>;
export const isStepCommand = (command: VoiceCommand): command is StepCommand =>
  command.kind === "next" || command.kind === "back" || command.kind === "repeat" || command.kind === "go-to" || command.kind === "restart";

/**
 * Applies a step command to a plan: where the person is afterwards, and what to say.
 * Pure, so the server and an offline phone reach the same answer.
 */
export function stepPlan(plan: Plan, command: StepCommand): { plan: Plan; say: string } {
  const last = plan.steps.length - 1;
  const at = (current: number, done = false, lead = "") => {
    const moved = { ...plan, current, done };
    return { plan: moved, say: done ? "That was the last step. All done." : lead + speakStep(moved, current) };
  };
  const finished = { plan, say: "You have finished all the steps. Say start over to go through them again." };
  switch (command.kind) {
    case "next":
      if (plan.done) return finished;
      return plan.current >= last ? at(last, true) : at(plan.current + 1);
    case "back":
      if (plan.done) return at(last);
      return at(Math.max(0, plan.current - 1), false, plan.current === 0 ? "You are on the first step. " : "");
    case "repeat":
      return plan.done ? finished : at(plan.current);
    case "go-to":
      return at(Math.min(Math.max(command.step, 0), last));
    case "restart":
      return at(0);
  }
}
