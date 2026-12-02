import * as React from 'react';
import { cn } from '~/lib/utils';

/** Error banner; `role="alert"` announces it without moving focus. The text carries the meaning, not the tint. */
export function Alert({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="alert"
      className={cn(
        'rounded-md border border-destructive bg-danger-tint px-3 py-2 text-sm text-destructive',
        className,
      )}
      {...props}
    />
  );
}
