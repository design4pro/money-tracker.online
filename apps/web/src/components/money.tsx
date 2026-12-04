import type { CSSProperties } from 'react';
import { useAmountsHidden } from '~/components/hide-amounts';
import { formatMoney, negate } from '~/lib/format';
import { cn } from '~/lib/utils';

const NBSP = '\u00a0';

/**
 * The width of a table column that holds amounts, and the width of the amount's box inside it (the column less the
 * cell's padding). 11 digits with sign and code ("−PLN 98,765,432,109.87", 22 characters) fit the box at the 12px
 * floor of `fit` by the budget of `CHAR_EM`: 22 × 0.6 × 12px = 158.4px, within 10rem (160px).
 */
export const AMOUNT_COLUMN = 'w-44';
export const AMOUNT_BOX = '10rem';

/**
 * The width `fit` budgets for each character of an amount, in em. In Inter Variable with tabular figures and
 * `geometricPrecision` a digit (and the minus) is 0.648em wide ("8888888888"), but a grouped amount mixes digits with
 * separators and code letters. Separators pull the average down (comma, point and space are 0.269em); code letters push
 * it up (0.653em a letter in PLN, 0.703em in USD, 0.854em in MWK). So "−PLN 987,654,321,098.76" averages 0.566em a
 * character and "987,654,321,098.765" 0.569em; the tightest case, "−KRW 987,654,321,098", averages 0.590em. The 0.6em
 * budget holds for every grouped amount with up to 3 decimals, with at least 1.6% to spare. A long run of decimals is
 * wider than that ("1.123456789012345678" averages 0.629em), so `fit` also budgets each digit at `DIGIT_EM` and each
 * separator at `SEPARATOR_EM`, and takes the larger of the two sums.
 */
const CHAR_EM = 0.6;
const DIGIT_EM = 0.65;
const SEPARATOR_EM = 0.3;

/** The width `fit` budgets for a whole amount, in em (see `CHAR_EM`). */
function budgetEm(text: string): number {
  let byGlyph = 0;
  for (const char of text) byGlyph += /[\d+−]/.test(char) ? DIGIT_EM : /[,.\s]/.test(char) ? SEPARATOR_EM : CHAR_EM;
  return Math.max(text.length * CHAR_EM, byGlyph);
}

/** The text `Money` prints for an amount, shown. */
function moneyText(
  amount: string,
  currency: string,
  {
    flow,
    change = false,
    code = true,
    exact = false,
  }: { flow?: 'in' | 'out'; change?: boolean; code?: boolean; exact?: boolean },
): string {
  const value = flow === 'out' ? negate(amount) : amount;
  const full = formatMoney({ amount: value, currency, sign: flow || change ? 'always' : 'auto', exact });
  // The code and the no-break space after it go; a sign before the code stays.
  return code ? full : full.replace(/^([+−]?)[^\u00a0]*\u00a0/, '$1');
}

/**
 * The width, in em, that `fit` budgets for an amount as `Money` would print it with the same options. It reads the
 * amount, never the Hide amounts state, so a box sized from it is the same whether amounts show or not.
 */
export function moneyWidthEm(
  amount: string,
  currency: string,
  opts: { flow?: 'in' | 'out'; change?: boolean; code?: boolean; exact?: boolean } = {},
): number {
  return budgetEm(moneyText(amount, currency, opts));
}

/**
 * An amount in Inter with tabular figures, so digits line up in columns. Meaning never rests on colour alone:
 * the sign is always printed.
 *
 * - `flow` is for movements stored as positive decimals whose direction comes from the transaction type:
 *   income gets "+" in the success colour, an expense gets "−" in the body colour. Zero has no sign, so it stays in
 *   the body colour either way.
 * - `change` is for a difference such as a net result: always signed, coloured by its sign.
 * - Without either the amount is a level (a balance, a total): plain, and red only when it is below zero.
 *
 * Long amounts (DESIGN.md, Money): an amount sits in a box whose width never depends on the amount, so hiding
 * amounts moves nothing.
 *
 * - `fit` is that box's width, a CSS length. An amount too long for it at the size of the text around it shrinks by its
 *   length (0.6em a character, `CHAR_EM`, or its glyphs' own widths where a run of digits is wider) to fit on one line,
 *   never below `fitMin` (12px by default). The size comes from the parent, so a caller sets the text size on the
 *   parent, not in `className`. The amount keeps the parent's line height and sits at the top of the line, so a smaller
 *   amount never makes its line taller. It is set with `text-rendering: geometricPrecision`: without it Chromium on
 *   Linux rounds each glyph's advance to a whole pixel, which makes an amount up to 0.608em a character wide at some
 *   sizes, more than the box allows for.
 * - `wrap` lets an amount that is still too long break after the currency code. Only for a box that keeps room for
 *   two lines whatever the amount (a list row that always has two lines, the centre of the dashboard's donut), so the
 *   break moves nothing.
 * - `code={false}` leaves the currency code out ("98,765,432,109.87"), for a figure that stands in for a field's value,
 *   where the code is not typed (Budget's Assigned field at rest). The sign stays.
 * - `exact` shows every decimal the amount has instead of rounding to the currency's ("1,400.125" for a PLN amount of
 *   1400.125), padded to the currency's decimals ("1,400.00" for 1400): the digits the field holds, grouped. Also for
 *   a figure that stands in for a field's value.
 *
 * While amounts are hidden ("Hide amounts" in the sidebar footer) the whole output is replaced: "••••" in
 * `text-subtle` for the eye and "amount hidden" for screen readers, with no figure, sign, currency or colour, at the
 * size of the text around it. `formatMoney` is not called then, so no figure reaches the page. The caller's layout
 * classes stay.
 */
export function Money({
  amount,
  currency,
  flow,
  change = false,
  fit,
  fitMin = '12px',
  wrap = false,
  code = true,
  exact = false,
  className,
}: {
  amount: string;
  currency: string;
  flow?: 'in' | 'out';
  change?: boolean;
  fit?: string;
  fitMin?: string;
  wrap?: boolean;
  code?: boolean;
  exact?: boolean;
  className?: string;
}) {
  const hidden = useAmountsHidden();
  if (hidden) {
    return (
      // `text-subtle` comes last, so `cn` drops any colour the caller passed.
      <span data-slot="money" data-masked="" className={cn('whitespace-nowrap tabular-nums', className, 'text-subtle')}>
        <span aria-hidden="true">••••</span>
        <span className="sr-only">amount hidden</span>
      </span>
    );
  }
  const text = moneyText(amount, currency, { flow, change, code, exact });
  const negative = text.startsWith('−');
  const positive = text.startsWith('+');
  // With `wrap` the no-break space after the code becomes a plain one, the only place the amount can break.
  const space = wrap ? text.indexOf(NBSP) : -1;
  const style = fit
    ? ({
        '--money-fit': `calc(${fit} / ${budgetEm(text).toFixed(2)})`,
        '--money-min': fitMin,
      } as CSSProperties)
    : undefined;
  return (
    <span
      data-slot="money"
      className={cn(
        'whitespace-nowrap tabular-nums',
        space > 0 && 'whitespace-normal',
        flow === 'in' && positive && 'text-success',
        change && positive && 'text-success',
        !flow && negative && 'text-destructive',
        className,
        fit &&
          'text-[length:max(var(--money-min),min(1em,var(--money-fit)))] align-top leading-[1lh] [text-rendering:geometricPrecision]',
      )}
      style={style}
    >
      {space > 0 ? `${text.slice(0, space)} ${text.slice(space + 1)}` : text}
    </span>
  );
}
