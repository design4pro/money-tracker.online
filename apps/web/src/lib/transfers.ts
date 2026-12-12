import { formatMoney } from '~/lib/format';

import type { TransactionDto } from '@mt/shared';

/** `amountsHidden`: "Hide amounts" is on, so a name leaves the amount out. */
export interface NameOptions {
  amountsHidden?: boolean;
}

/** How many characters of a note a title or an accessible name shows before it is cut. */
export const NOTE_LIMIT = 60;

let graphemes: Intl.Segmenter | null | undefined;

/**
 * Splits text into characters as they read (grapheme clusters). The segmenter is made on first use, so a module
 * that imports this file still loads in a browser without `Intl.Segmenter` (Firefox before 125). There the text is
 * split into code points instead, which can split a flag or a family emoji but never half of one code point.
 */
function characters(text: string): string[] {
  if (graphemes === undefined) {
    graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'grapheme' }) : null;
  }
  return graphemes ? Array.from(graphemes.segment(text), (part) => part.segment) : Array.from(text);
}

/**
 * Shortens a note for a title or an accessible name. Notes can be 2048 characters long, so a long one is cut at the
 * last word break within `limit` characters and ends with "…". Characters are counted as they read (grapheme
 * clusters), so a flag or a family emoji is never split. A single word longer than the limit is cut inside the word.
 * Trailing spaces and punctuation are dropped before the "…", unless that would leave nothing. Line breaks and runs
 * of spaces become one space.
 */
export function shortenNote(note: string, limit = NOTE_LIMIT): string {
  const chars = characters(note.trim().replace(/\s+/g, ' '));
  if (chars.length <= limit) return chars.join('');
  const head = chars.slice(0, limit);
  // A break right after the limit means the head already ends on a whole word.
  const space = chars[limit] === ' ' ? limit : head.lastIndexOf(' ');
  const cut = (space > 0 ? head.slice(0, space) : head).join('');
  const trimmed = cut.replace(/[\s,;:.–—-]+$/u, '');
  return `${trimmed || cut}…`;
}

/** A transaction's note, shortened, or "No note", where a transaction is listed by its note. */
export function noteLabel({ note }: Pick<TransactionDto, 'note'>): string {
  return note ? shortenNote(note) : 'No note';
}

/**
 * Describes a transfer that has no note by what is on screen, e.g. "USD 2,340.10 from Main current account to Credit
 * card". `legs` are the transfer's legs that are listed: the sending leg is the expense, the receiving leg the income.
 * When only one is listed (a list filtered by one account), it says which way that one moved: "USD 2,340.10 sent from
 * Main current account", "EUR 540.00 received in Credit card". The amount is the one that leg holds. While amounts
 * are hidden it is left out: "from Main current account to Credit card", "sent from Main current account".
 */
function describeLegs(
  legs: TransactionDto[],
  accountName: (accountId: string) => string,
  { amountsHidden = false }: NameOptions,
): string | null {
  const from = legs.find((leg) => leg.type === 'expense');
  const to = legs.find((leg) => leg.type === 'income');
  const amount = (leg: TransactionDto) =>
    amountsHidden ? '' : `${formatMoney({ amount: leg.amount, currency: leg.currencyCode })} `;
  if (from && to) return `${amount(from)}from ${accountName(from.accountId)} to ${accountName(to.accountId)}`;
  if (from) return `${amount(from)}sent from ${accountName(from.accountId)}`;
  if (to) return `${amount(to)}received in ${accountName(to.accountId)}`;
  return null;
}

/** The note the transfer is named by, shortened, or null when it has none. */
function transferNote(legs: TransactionDto[]): string | null {
  const note = (legs.find((leg) => leg.type === 'expense') ?? legs[0])?.note?.trim();
  return note ? shortenNote(note) : null;
}

/**
 * Completes the accessible names of a transfer leg's row actions: "Edit transfer Rainy day", "More actions for
 * transfer USD 2,340.10 from Main current account to Credit card", "Restore transfer EUR 540.00 received in Credit
 * card". A leg's actions act on the whole transfer, so the name describes the transfer (DESIGN.md, Row actions).
 */
export function transferName(
  legs: TransactionDto[],
  accountName: (accountId: string) => string,
  options: NameOptions = {},
): string {
  const name = transferNote(legs) ?? describeLegs(legs, accountName, options);
  return name ? `transfer ${name}` : 'transfer';
}

/**
 * The title of the dialog that deletes a transfer for good. It names the transfer as every delete does (DESIGN.md,
 * Row actions): by its note in quotes when it has one, otherwise by its amount and accounts. See `describeLegs` for
 * the wording when only one leg is listed. While amounts are hidden it names only the accounts: "Delete the transfer
 * from Main current account to Credit card?".
 */
export function deleteTransferTitle(
  legs: TransactionDto[],
  accountName: (accountId: string) => string,
  options: NameOptions = {},
): string {
  const note = transferNote(legs);
  if (note) return `Delete transfer “${note}”?`;
  const described = describeLegs(legs, accountName, options);
  if (!described) return 'Delete this transfer?';
  return options.amountsHidden ? `Delete the transfer ${described}?` : `Delete the transfer of ${described}?`;
}

/**
 * Whether a transfer's edit form will ask for the amount received: true when the two legs are in different
 * currencies. One listed leg is enough, since each leg carries the currency of the other leg
 * (`transferCurrencyCode`). Without it, the two listed legs are compared, and a lone leg counts as one currency.
 */
export function listedAsCrossCurrency(legs: TransactionDto[]): boolean {
  if (legs.some((leg) => leg.transferCurrencyCode && leg.transferCurrencyCode !== leg.currencyCode)) return true;
  const from = legs.find((leg) => leg.type === 'expense');
  const to = legs.find((leg) => leg.type === 'income');
  return Boolean(from && to && from.currencyCode !== to.currencyCode);
}

/** Why the two ticked rows cannot be linked as a transfer, or null when they can. The API checks the same again. */
export function linkRefusal([first, second]: [TransactionDto, TransactionDto]): string | null {
  const rows = [first, second];
  if (first.type === second.type) return 'Pick one expense and one income';
  if (first.accountId === second.accountId) return 'Pick transactions on two different accounts';
  if (rows.some((row) => row.isPlanned)) return 'Planned transactions cannot be linked';
  if (rows.some((row) => row.splits.length > 0)) return 'Split transactions cannot be linked';
  if (rows.some((row) => row.transferId)) return 'One of them is already a transfer';
  return null;
}
