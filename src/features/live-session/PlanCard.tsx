import type { Plan } from "../../../contracts";

/**
 * The step the person is on, large enough to read from arm's length. The buttons do
 * exactly what saying "back", "repeat" and "next" does, for when speaking is not possible.
 * Without a connection the steps cannot be moved through, so all of them are listed instead.
 */
export function PlanCard({ plan, onCommand }: { plan: Plan; onCommand?: (say: "back" | "repeat" | "next") => void }) {
  const total = plan.steps.length;
  return (
    <section className="plan-card" aria-label={`Steps: ${plan.title}`}>
      <div className="plan-head">
        <span className="plan-count">{plan.done ? `All ${total} steps done` : `Step ${plan.current + 1} of ${total}`}</span>
        <span className="plan-title">{plan.title}</span>
      </div>
      <progress max={total} value={plan.done ? total : plan.current} aria-hidden="true" />
      {onCommand ? (
        <>
          <p className="plan-step" aria-live="polite">
            {plan.done ? "That was the last step." : plan.steps[plan.current]}
          </p>
          <div className="plan-buttons">
            <button type="button" className="button secondary" onClick={() => onCommand("back")}>
              Back
            </button>
            <button type="button" className="button secondary" onClick={() => onCommand("repeat")}>
              Repeat
            </button>
            <button type="button" className="button secondary" disabled={plan.done} onClick={() => onCommand("next")}>
              Next
            </button>
          </div>
        </>
      ) : (
        <ol className="plan-list">
          {plan.steps.map((step, i) => (
            <li key={i} aria-current={!plan.done && i === plan.current ? "step" : undefined}>
              {step}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
