import { Avatar, AvatarFallback } from '~/components/ui/avatar';
import { cn } from '~/lib/utils';

/** Literal class names, so Tailwind finds them. */
const TINTS = ['bg-chart-1/25', 'bg-chart-2/25', 'bg-chart-3/25', 'bg-chart-4/25', 'bg-chart-5/25', 'bg-chart-6/25'];

/** The tint of an account: picked from its id, so it never changes and is the same on the server and in the browser. */
export function avatarTint(id: string): string {
  let sum = 0;
  for (let i = 0; i < id.length; i += 1) sum += id.charCodeAt(i);
  return TINTS[sum % TINTS.length]!;
}

/** The first character of the name, whole even when it is an emoji or a surrogate pair. */
export function avatarLetter(name: string): string {
  return (Array.from(name.trim())[0] ?? '?').toLocaleUpperCase('en-GB');
}

/**
 * A 20px disc with the account's first letter on a quiet categorical tint. It helps scanning a list and never
 * identifies an account on its own, so screen readers skip it: the name sits right next to it.
 */
export function AccountAvatar({ id, name, className }: { id: string; name: string; className?: string }) {
  return (
    <Avatar aria-hidden="true" className={cn('size-5', className)}>
      <AvatarFallback className={cn('text-xs font-medium text-strong', avatarTint(id))}>
        {avatarLetter(name)}
      </AvatarFallback>
    </Avatar>
  );
}
