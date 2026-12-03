import * as React from 'react';
import { cn } from '~/lib/utils';

/**
 * `variant="layer"` is the LayerCard: an elevated frame whose header strip sits on the frame and whose content sits
 * on a base panel inside it (DESIGN.md, Cards).
 */
function Card({
  className,
  variant = 'default',
  ...props
}: React.ComponentProps<'div'> & { variant?: 'default' | 'layer' }) {
  return (
    <div
      data-slot="card"
      data-variant={variant}
      className={cn(
        'group/card flex flex-col gap-6 rounded-xl bg-card py-6 text-card-foreground shadow-xs ring ring-border',
        'data-[variant=layer]:gap-0 data-[variant=layer]:overflow-hidden data-[variant=layer]:bg-elevated data-[variant=layer]:py-0 data-[variant=layer]:shadow-none data-[variant=layer]:ring-hairline',
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        '@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 px-6 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6',
        // The layer strip reserves no empty description row, so a title-only strip stays tight.
        'group-data-[variant=layer]/card:grid-rows-[auto] group-data-[variant=layer]/card:gap-y-1 group-data-[variant=layer]/card:px-4 group-data-[variant=layer]/card:py-3',
        className,
      )}
      {...props}
    />
  );
}

// In the LayerCard strip the title's line is 20px, the same as a KPI label, so a title-only strip is 44px tall
// (12px + 20px + 12px) whatever the title's size.
function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-title"
      className={cn('leading-none font-semibold group-data-[variant=layer]/card:leading-5', className)}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="card-description" className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn('col-start-2 row-span-2 row-start-1 self-start justify-self-end', className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-content"
      className={cn(
        'px-6',
        'group-data-[variant=layer]/card:rounded-xl group-data-[variant=layer]/card:bg-card group-data-[variant=layer]/card:p-4 group-data-[variant=layer]/card:ring group-data-[variant=layer]/card:ring-fill',
        className,
      )}
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex items-center px-6 [.border-t]:pt-6 group-data-[variant=layer]/card:px-4 group-data-[variant=layer]/card:py-3',
        className,
      )}
      {...props}
    />
  );
}

export { Card, CardHeader, CardFooter, CardTitle, CardAction, CardDescription, CardContent };
