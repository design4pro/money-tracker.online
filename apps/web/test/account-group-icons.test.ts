import {
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  Ellipsis,
  Eye,
  EyeOff,
  LogOut,
  Plus,
  UserRound,
  type LucideIcon,
} from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_GROUP_ICONS } from '~/lib/account-group-icons';
import { MAIN_NAV, PLANNING_LINKS, SETTINGS_ICON } from '~/lib/navigation';

import { ACCOUNT_CATEGORIES } from '@mt/shared';

/** Icons the sidebar's own controls use; a type icon must never look like one of them. */
const SIDEBAR_CONTROL_ICONS: LucideIcon[] = [
  ChevronRight,
  ChevronUp,
  ChevronsUpDown,
  Ellipsis,
  Plus,
  Eye,
  EyeOff,
  LogOut,
  UserRound,
];

const KEYS = [...ACCOUNT_CATEGORIES, 'other'] as const;

describe('ACCOUNT_GROUP_ICONS', () => {
  it('has an icon for every account type and "Other"', () => {
    for (const key of KEYS) expect(ACCOUNT_GROUP_ICONS[key], key).toBeDefined();
    expect(Object.keys(ACCOUNT_GROUP_ICONS).sort()).toEqual([...KEYS].sort());
  });

  it('gives each type its own icon', () => {
    const icons = KEYS.map((key) => ACCOUNT_GROUP_ICONS[key]);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it('uses no icon of the navigation', () => {
    const nav = new Set<LucideIcon>([
      ...MAIN_NAV.map((item) => item.icon),
      ...PLANNING_LINKS.map((item) => item.icon),
      SETTINGS_ICON,
    ]);
    for (const key of KEYS) expect(nav.has(ACCOUNT_GROUP_ICONS[key]), key).toBe(false);
  });

  it('uses no icon of a sidebar control', () => {
    const controls = new Set(SIDEBAR_CONTROL_ICONS);
    for (const key of KEYS) expect(controls.has(ACCOUNT_GROUP_ICONS[key]), key).toBe(false);
  });
});
