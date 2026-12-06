import type { ReactNode } from 'react';

/** The visible reason a control is disabled; the control points at it with `aria-describedby`. */
export function Refusal({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="max-w-prose text-sm text-muted-foreground">
      {children}
    </p>
  );
}
