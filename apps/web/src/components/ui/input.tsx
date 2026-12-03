import * as React from 'react';
import { cn } from '~/lib/utils';

// Deviation from shadcn: 40px tall, 44px on coarse pointers; the file button uses the outline-button look.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-xs transition-[color,box-shadow] outline-none pointer-coarse:h-11 selection:bg-primary selection:text-primary-foreground file:mr-3 file:inline-flex file:h-7 file:cursor-pointer file:rounded-sm file:border file:border-input file:bg-background file:px-2.5 file:text-sm file:font-medium file:text-foreground hover:file:bg-accent placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm dark:bg-input/30',
        'focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
