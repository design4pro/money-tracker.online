import { describe, expect, it } from 'vitest';
import {
  isPathActive,
  isPlanningPath,
  isSettingsPath,
  MAIN_NAV,
  PAGE_LINKS,
  PLANNING_LINKS,
  SETTINGS_LINKS,
} from '~/lib/navigation';

describe('navigation', () => {
  it('has the five main items in order, with Planning holding Budget, Goals and Recurring', () => {
    expect(MAIN_NAV.map((item) => item.label)).toEqual([
      'Dashboard',
      'Accounts',
      'Transactions',
      'Planning',
      'Analytics',
    ]);
    expect(MAIN_NAV.find((item) => item.label === 'Planning')?.children).toBe(PLANNING_LINKS);
    expect(PLANNING_LINKS.map((link) => link.to)).toEqual(['/budget', '/goals', '/recurring']);
  });

  it('lists the Settings sub-pages', () => {
    expect(SETTINGS_LINKS.map((link) => [link.to, link.label])).toEqual([
      ['/settings', 'General'],
      ['/settings/categories', 'Categories'],
      ['/settings/tags', 'Tags'],
      ['/settings/payees', 'Payees'],
      ['/settings/data', 'Import and export'],
      ['/settings/sign-in', 'Sign-in'],
    ]);
  });

  it.each([
    ['/settings', '/settings/tags', false],
    ['/settings', '/settings', true],
    ['/settings/tags', '/settings/tags', true],
    ['/accounts', '/accounts', true],
    ['/transactions', '/transactions/x', true],
    ['/budget', '/budgets-x', false],
  ])('isPathActive(%s, %s) is %s', (to, pathname, expected) => {
    expect(isPathActive(to, pathname)).toBe(expected);
  });

  it.each([
    ['/budget', true],
    ['/goals', true],
    ['/recurring', true],
    ['/budgets-x', false],
    ['/dashboard', false],
  ])('isPlanningPath(%s) is %s', (pathname, expected) => {
    expect(isPlanningPath(pathname)).toBe(expected);
  });

  it('marks Settings as the section on every Settings page', () => {
    expect(isSettingsPath('/settings')).toBe(true);
    expect(isSettingsPath('/settings/payees')).toBe(true);
    expect(isSettingsPath('/settingsx')).toBe(false);
  });

  it('lists every destination once for the command palette', () => {
    const expected = [
      ...MAIN_NAV.filter((item) => !item.children).map((item) => item.to),
      ...PLANNING_LINKS.map((link) => link.to),
      ...SETTINGS_LINKS.map((link) => link.to),
    ];
    const targets = PAGE_LINKS.map((link) => link.to);
    expect([...targets].sort()).toEqual([...expected].sort());
    expect(new Set(targets).size).toBe(targets.length);
    expect(PAGE_LINKS.filter((link) => link.label.toLowerCase().includes('budg')).map((l) => l.label)).toEqual([
      'Budget',
    ]);
  });
});
