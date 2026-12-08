import { Globe, Repeat, Target, Wallet } from 'lucide-react';
import type { IconName } from '~/lib/code-content';

const icons = { globe: Globe, wallet: Wallet, target: Target, repeat: Repeat } satisfies Record<IconName, unknown>;

export function FeatureIcon({ name }: { name: IconName }) {
  const Icon = icons[name];
  return <Icon aria-hidden="true" className="size-5 text-foreground" />;
}
