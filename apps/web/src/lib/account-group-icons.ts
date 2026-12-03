import {
  BanknoteArrowDown,
  Banknote,
  Bitcoin,
  Car,
  Coins,
  CreditCard,
  Gift,
  HandCoins,
  Landmark,
  Layers,
  type LucideIcon,
  Shapes,
  TrendingUp,
  Umbrella,
} from 'lucide-react';
import type { AccountGroupKey } from '~/lib/account-groups';

/**
 * One icon per account type, shown on the group rows in the sidebar. Each differs from the others, from the
 * navigation icons and from the icons of the sidebar's own controls, because in the icon rail it is the only clue.
 */
export const ACCOUNT_GROUP_ICONS: Record<AccountGroupKey, LucideIcon> = {
  general: Layers,
  cash: Banknote,
  'current-account': Landmark,
  'credit-card': CreditCard,
  saving: Coins,
  bonus: Gift,
  insurance: Umbrella,
  investment: TrendingUp,
  loan: HandCoins,
  overdraft: BanknoteArrowDown,
  crypto: Bitcoin,
  vehicle: Car,
  other: Shapes,
};
