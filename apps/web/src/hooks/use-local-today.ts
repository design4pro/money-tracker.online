import { useSyncExternalStore } from 'react';
import { localToday } from '~/lib/local-date';

const subscribe = () => () => {};
const serverToday = () => null;

/**
 * Today's date as `YYYY-MM-DD` in the user's time zone, for date fields that default to today. It is `null` on the
 * server, which runs in UTC and does not know the user's zone, and while the browser hydrates a server render, so
 * both render the same markup. React renders again with the local date straight after hydration, in the same task as
 * the page marks itself hydrated, and a form mounted later on the client gets the local date in its first render. An
 * uncontrolled date input whose `defaultValue` goes from empty to this date shows it, as long as the user has not
 * typed in it, and a form reset returns to it.
 */
export function useLocalToday(): string | null {
  return useSyncExternalStore(subscribe, localToday, serverToday);
}
