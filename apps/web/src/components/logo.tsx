import { cn } from '~/lib/utils';

/**
 * Horizontal "Orbita" lockup. Both variants are rendered and CSS shows the one matching the colour mode;
 * the hidden one is `display: none`, so assistive technology only meets the logo once.
 * Height is at least 24px, the minimum for the lockup.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <>
      <img
        src="/brand/lockup-horizontal-light.svg"
        alt="money-tracker.online"
        width={221}
        height={28}
        className={cn('h-7 w-auto dark:hidden', className)}
      />
      <img
        src="/brand/lockup-horizontal-dark.svg"
        alt="money-tracker.online"
        width={221}
        height={28}
        className={cn('hidden h-7 w-auto dark:block', className)}
      />
    </>
  );
}

/**
 * The "Orbita" mark alone, for the sidebar's icon rail: 24px, cropped from the lockup, with the same name. As with
 * the lockup, CSS shows the variant that matches the colour mode.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <>
      <img
        src="/brand/mark-light.svg"
        alt="money-tracker.online"
        width={24}
        height={24}
        className={cn('size-6 dark:hidden', className)}
      />
      <img
        src="/brand/mark-dark.svg"
        alt="money-tracker.online"
        width={24}
        height={24}
        className={cn('hidden size-6 dark:block', className)}
      />
    </>
  );
}
