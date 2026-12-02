import * as React from 'react';
import { cn } from '~/lib/utils';

/** A decorative rule: `hairline`-level contrast is enough because it carries no meaning. */
export function Separator({ className, ...props }: React.ComponentProps<'hr'>) {
  return <hr className={cn('border-0 border-t border-border', className)} {...props} />;
}
