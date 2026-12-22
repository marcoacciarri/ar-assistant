import type { ReactNode } from "react";

/** A problem the person needs to know about, announced by screen readers. Renders nothing unless `when` is true. */
export function Alert({ when = true, children }: { when?: boolean; children: ReactNode }) {
  if (!when) return null;
  return (
    <p className="message" role="alert">
      {children}
    </p>
  );
}

/** The one sentence for "the server could not be told": used wherever a choice is saved. */
export const NOT_SAVED = "Could not save your choice. Check your connection and try again.";
