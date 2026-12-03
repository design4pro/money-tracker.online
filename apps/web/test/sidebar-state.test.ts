import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_SIDEBAR_STATE,
  parseSidebarCookie,
  readCookie,
  serializeSidebarCookie,
  sidebarStateFromCookies,
  updateSidebarCookie,
  type SidebarState,
} from '~/lib/sidebar-state';

describe('sidebar state cookie', () => {
  it('defaults to an open sidebar, closed Planning, open groups, zero balances and amounts shown', () => {
    expect(DEFAULT_SIDEBAR_STATE).toEqual({
      open: true,
      planningOpen: false,
      closedGroups: [],
      hideZero: false,
      amountsHidden: false,
    });
  });

  it.each([
    ['ha:1', true],
    ['ha:0', false],
    ['ha:2', false],
    ['ha', false],
  ])('reads Hide amounts from %j as %j', (raw, amountsHidden) => {
    expect(parseSidebarCookie(raw, undefined).amountsHidden).toBe(amountsHidden);
  });

  it('round-trips through serialize and parse', () => {
    const state: SidebarState = {
      open: false,
      planningOpen: true,
      closedGroups: ['cash', 'credit-card', 'other'],
      hideZero: true,
      amountsHidden: true,
    };
    expect(parseSidebarCookie(serializeSidebarCookie(state), 'false')).toEqual(state);
    expect(parseSidebarCookie(serializeSidebarCookie(DEFAULT_SIDEBAR_STATE), 'true')).toEqual(DEFAULT_SIDEBAR_STATE);
  });

  it('keeps closed groups in a fixed order', () => {
    expect(parseSidebarCookie('credit-card:0,cash:0', undefined).closedGroups).toEqual(['cash', 'credit-card']);
  });

  it.each([undefined, '', 'garbage', ';;;', 'planning', 'planning:yes', 'nope:1,evil:0,__proto__:0'])(
    'gives the defaults for %j',
    (raw) => {
      expect(parseSidebarCookie(raw, undefined)).toEqual(DEFAULT_SIDEBAR_STATE);
    },
  );

  it('ignores unknown keys but keeps known ones', () => {
    expect(parseSidebarCookie('evil:0,hz:1,cash:0', undefined)).toEqual({
      ...DEFAULT_SIDEBAR_STATE,
      hideZero: true,
      closedGroups: ['cash'],
    });
  });

  it('lets the last of duplicate keys win', () => {
    expect(parseSidebarCookie('planning:1,planning:0,cash:0,cash:1', undefined)).toEqual(DEFAULT_SIDEBAR_STATE);
  });

  it('reads an encoded value', () => {
    expect(parseSidebarCookie(encodeURIComponent('planning:1'), undefined).planningOpen).toBe(true);
  });

  it.each([
    ['true', true],
    ['false', false],
    [undefined, true],
    ['maybe', true],
  ])('maps sidebar_state %j to open %j', (value, open) => {
    expect(parseSidebarCookie(undefined, value).open).toBe(open);
  });

  it('reads both cookies from a Cookie header', () => {
    const header = 'a=1; mt_sidebar=planning%3A1%2Chz%3A1; sidebar_state=false; b=2';
    expect(readCookie(header, 'sidebar_state')).toBe('false');
    expect(readCookie(header, 'missing')).toBeUndefined();
    expect(sidebarStateFromCookies(header)).toEqual({
      ...DEFAULT_SIDEBAR_STATE,
      open: false,
      planningOpen: true,
      hideZero: true,
    });
    expect(sidebarStateFromCookies(null)).toEqual(DEFAULT_SIDEBAR_STATE);
  });

  describe('updateSidebarCookie', () => {
    afterEach(() => {
      document.cookie = 'mt_sidebar=; path=/; max-age=0';
    });

    it('merges a change into the stored state', () => {
      updateSidebarCookie({ planningOpen: true });
      updateSidebarCookie({ closedGroups: ['loan'] });
      expect(sidebarStateFromCookies(document.cookie)).toEqual({
        ...DEFAULT_SIDEBAR_STATE,
        planningOpen: true,
        closedGroups: ['loan'],
      });
    });

    it('stores Hide amounts and keeps the other keys', () => {
      updateSidebarCookie({ planningOpen: true, closedGroups: ['cash'] });
      updateSidebarCookie({ amountsHidden: true });
      expect(document.cookie).toContain('ha%3A1');
      expect(sidebarStateFromCookies(document.cookie)).toEqual({
        ...DEFAULT_SIDEBAR_STATE,
        planningOpen: true,
        closedGroups: ['cash'],
        amountsHidden: true,
      });
    });
  });
});
