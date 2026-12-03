import { render } from '@testing-library/react';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { useEffect, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';

const routes = resolve(process.cwd(), 'src/routes');

describe('useMarkHydrated', () => {
  afterEach(() => {
    delete document.documentElement.dataset.hydrated;
  });

  it('sets the flag only after the effects of everything the component renders', () => {
    const seen: (string | undefined)[] = [];
    function Child() {
      useEffect(() => {
        seen.push(document.documentElement.dataset.hydrated);
      }, []);
      return null;
    }
    function Layout({ children }: { children: ReactNode }) {
      useMarkHydrated();
      return <div>{children}</div>;
    }
    render(
      <Layout>
        <Child />
      </Layout>,
    );
    expect(seen).toEqual([undefined]);
    expect(document.documentElement.dataset.hydrated).toBe('true');
  });

  it('is called by every top-level route that renders a page, and by the root error page', () => {
    const pages = readdirSync(routes)
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => [file, readFileSync(resolve(routes, file), 'utf8')] as const)
      .filter(([, source]) => /\b(component|errorComponent):/.test(source));
    expect(pages.map(([file]) => file)).toContain('_app.tsx');
    for (const [file, source] of pages) expect(source, file).toContain('useMarkHydrated()');
  });
});
