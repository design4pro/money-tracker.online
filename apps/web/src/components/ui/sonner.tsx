import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from 'lucide-react';
import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { useIsMobile } from '~/hooks/use-mobile';

/**
 * Deviations from shadcn: no next-themes; the colours come from light-dark() tokens, so the theme follows the system.
 * Toasts use the app's font and a `danger` error icon, and on phones they come in at the top, because form dialogs
 * there are sheets rising from the bottom and a toast at the bottom would cover their buttons.
 */
const Toaster = ({ ...props }: ToasterProps) => {
  const mobile = useIsMobile();
  return (
    <Sonner
      theme="system"
      position={mobile ? 'top-center' : 'bottom-right'}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4 text-danger" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          '--normal-bg': 'var(--popover)',
          '--normal-text': 'var(--popover-foreground)',
          '--normal-border': 'var(--border)',
          '--border-radius': 'var(--radius)',
          fontFamily: 'var(--font-sans)',
        } as React.CSSProperties
      }
      {...props}
    />
  );
};

export { Toaster };
