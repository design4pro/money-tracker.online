import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';
import { cn } from '~/lib/utils';

/** Status pill. The text always says the state; the tint only supports it (never colour alone). */
const badgeVariants = cva('inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium', {
  variants: {
    variant: {
      neutral: 'bg-secondary text-secondary-foreground',
      success: 'border-transparent bg-success-tint text-success',
      warning: 'border-transparent bg-warning-tint text-warning',
      info: 'border-transparent bg-info-tint text-info',
      danger: 'border-transparent bg-danger-tint text-danger',
    },
  },
  defaultVariants: { variant: 'neutral' },
});

export function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
