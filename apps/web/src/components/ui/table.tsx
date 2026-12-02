import * as React from 'react';
import { cn } from '~/lib/utils';

/** The wrapper scrolls horizontally on narrow screens and is keyboard-focusable so it can be scrolled (WCAG 2.1.1). */
export function Table({ className, ...props }: React.ComponentProps<'table'>) {
  return (
    <div className="relative w-full overflow-x-auto" tabIndex={0} role="region" aria-label={props['aria-label']}>
      <table className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  );
}
export function TableHeader(props: React.ComponentProps<'thead'>) {
  return <thead {...props} />;
}
export function TableBody(props: React.ComponentProps<'tbody'>) {
  return <tbody {...props} />;
}
export function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return <tfoot className={cn('font-medium', className)} {...props} />;
}
export function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return <tr className={cn('border-b transition-colors hover:bg-muted/50', className)} {...props} />;
}
export function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th className={cn('h-9 px-3 text-left align-middle font-medium text-muted-foreground', className)} {...props} />
  );
}
export function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return <td className={cn('px-3 py-1.5 align-middle', className)} {...props} />;
}
export function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return <caption className={cn('mt-4 text-sm text-muted-foreground', className)} {...props} />;
}
