import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestHeaders } from '@tanstack/react-start/server';
import { sidebarStateFromCookies, type SidebarState } from '~/lib/sidebar-state';

/**
 * The sidebar state from the request's cookies on the server and from `document.cookie` in the browser, so the
 * server-rendered HTML already has the right groups open and hydration matches it.
 */
export const readSidebarState = createIsomorphicFn()
  .server((): SidebarState => sidebarStateFromCookies(getRequestHeaders().get('cookie')))
  .client((): SidebarState => sidebarStateFromCookies(document.cookie));
