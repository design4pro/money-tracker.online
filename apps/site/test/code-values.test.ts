import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { DEMO_LIFETIME_MS } from '../../../packages/auth/src/demo';
import { TRASH_RETENTION_DAYS } from '../../api/src/lib/purge-trash';
import { SIDEBAR_COOKIE } from '../../web/src/lib/sidebar-state';
import { demo } from '../seed/home/content';

const privacy = readFileSync(new URL('../seed/legal/privacy.md', import.meta.url), 'utf8');

// The official shadcn component keeps its cookie name to itself, so it is read from the source.
const sidebar = readFileSync(new URL('../../web/src/components/ui/sidebar.tsx', import.meta.url), 'utf8');
const shadcnCookie = /const SIDEBAR_COOKIE_NAME = ['"]([^'"]+)['"]/.exec(sidebar)?.[1];

const hours = `${DEMO_LIFETIME_MS / (60 * 60 * 1000)} hours`;

/** The seed only fills a new site, so a changed value also needs the published text edited. */
const stale = (value: string) =>
  `The starting content no longer states "${value}". Update apps/site/seed/, regenerate seed.json, and label the PR ` +
  '`site-content`: production text must be updated by hand.';

describe('starting content states the values in code', () => {
  it('the demo section states how long a demo lasts', () => {
    expect(demo.text, stale(hours)).toContain(`resets after ${hours}`);
  });

  it('the privacy policy states how long a demo lasts', () => {
    expect(privacy, stale(hours)).toContain(`removed after ${hours}`);
    expect(privacy, stale(hours)).toContain(`or ${hours} for a demo`);
  });

  it('the privacy policy states how long the trash keeps transactions', () => {
    const days = `${TRASH_RETENTION_DAYS} days`;
    expect(privacy, stale(days)).toContain(`restore them for ${days}`);
  });

  it('the privacy policy names the sidebar cookies', () => {
    expect(shadcnCookie, 'SIDEBAR_COOKIE_NAME was not found in the shadcn sidebar').toBeDefined();
    for (const name of [SIDEBAR_COOKIE, shadcnCookie!]) {
      expect(privacy, stale(name)).toContain(`- \`${name}\` (cookie)`);
    }
  });
});
