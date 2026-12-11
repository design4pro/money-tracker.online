const format = new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeStyle: 'short', timeZone: 'UTC' });

/** A mail does not know the reader's time zone, so it states the one it shows. */
export const utcTime = (date: Date) => `${format.format(date)} UTC`;
