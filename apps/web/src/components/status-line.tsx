import type { ReactNode, Ref } from 'react';
import { cn } from '~/lib/utils';

/**
 * Says what an action did, and takes focus when the control that did it is gone. Rendered even when empty, so screen
 * readers hear the text arrive.
 */
export function StatusLine({
  ref,
  className,
  children,
}: {
  ref: Ref<HTMLParagraphElement>;
  className?: string;
  children: ReactNode;
}) {
  return (
    <p
      ref={ref}
      role="status"
      tabIndex={-1}
      className={cn(
        'rounded-sm text-sm text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring',
        className,
      )}
    >
      {children}
    </p>
  );
}
