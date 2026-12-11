import { Link } from '@tanstack/react-router';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { buttonVariants } from '~/components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Tooltip, TooltipContent, TooltipTrigger } from '~/components/ui/tooltip';
import { cn } from '~/lib/utils';

/**
 * A dashboard widget: a LayerCard that is a region named by its title. Its panel fills the card, so cards that share
 * a grid row are as tall as each other. The header's controls overlap its padding, so the strip is 44px tall (12px,
 * the title's 20px line, 12px) with or without them, on a touch screen too.
 */
export function WidgetCard({
  id,
  title,
  action,
  children,
  className,
}: {
  /** The widget's id: `data-widget`, and the base of the title's id. */
  id: string;
  title: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card
      variant="layer"
      role="region"
      aria-labelledby={`${id}-title`}
      data-widget={id}
      className={cn('h-full min-w-0', className)}
    >
      <CardHeader>
        <CardTitle role="heading" aria-level={2} id={`${id}-title`} className="text-lg">
          {title}
        </CardTitle>
        {/*
          One row: the action keeps to the title's row (CardAction spans two by default, which would add the empty
          second row and its gap to the strip).
        */}
        {action && (
          <CardAction className="row-span-1 -my-1.5 flex items-center gap-1 pointer-coarse:-my-3">{action}</CardAction>
        )}
      </CardHeader>
      <CardContent className="min-w-0 flex-1">{children}</CardContent>
    </Card>
  );
}

/** The ↗ link from a widget to the page with its full figures. The tooltip shows its name to pointer users. */
export function WidgetLink({
  to,
  search,
  label,
}: {
  to:
    | '/accounts'
    | '/transactions'
    | '/analytics'
    | '/analytics/net-worth'
    | '/recurring'
    | '/budget'
    | '/goals'
    | '/trackers';
  search?: { month: string };
  label: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link
          to={to}
          search={search}
          aria-label={label}
          className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })}
        >
          <ArrowUpRight aria-hidden="true" />
        </Link>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
