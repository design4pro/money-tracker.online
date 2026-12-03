import * as React from 'react';
import { cn } from '~/lib/utils';

// Deviations from shadcn: 44px tall on coarse pointers; the file button uses the outline-button look; a date field
// keeps the 3px ring while focus sits on its calendar button, which `:focus-visible` on the input does not see.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-9 w-full min-w-0 rounded-md border border-input bg-control px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none pointer-coarse:h-11 selection:bg-primary selection:text-primary-foreground file:mr-3 file:inline-flex file:h-7 file:cursor-pointer file:rounded-sm file:border file:border-input file:bg-background file:px-2.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-accent placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring',
        '[&[type=date]:focus-within]:border-ring [&[type=date]:focus-within]:ring-[3px] [&[type=date]:focus-within]:ring-ring',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
