import { createRootRoute, HeadContent, Outlet, Scripts, type ErrorComponentProps } from '@tanstack/react-router';
import { type ReactNode } from 'react';
import { RouteError } from '~/components/route-status';
import { Toaster } from '~/components/ui/sonner';
import { useMarkHydrated } from '~/hooks/use-mark-hydrated';

import appCss from '../styles.css?url';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { name: 'color-scheme', content: 'light dark' },
      { title: 'money-tracker.online' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
      { rel: 'icon', href: '/favicon.ico', sizes: '16x16 32x32 48x48' },
      { rel: 'apple-touch-icon', href: '/apple-touch-icon-180.png' },
    ],
  }),
  component: () => (
    <RootDocument>
      <Outlet />
    </RootDocument>
  ),
  // An error above every page still gets the document, the page padding and a link home.
  errorComponent: RootError,
});

function RootError(props: ErrorComponentProps) {
  useMarkHydrated();
  return (
    <RootDocument>
      <main id="main" tabIndex={-1}>
        <RouteError {...props} />
      </main>
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  // `data-hydrated` is set by the page inside, see `useMarkHydrated`.
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {/* First focusable element: lets keyboard users skip the navigation (WCAG 2.4.1). */}
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
        >
          Skip to content
        </a>
        {children}
        <Toaster />
        <Scripts />
      </body>
    </html>
  );
}
