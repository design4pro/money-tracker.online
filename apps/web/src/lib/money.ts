/**
 * Formats a decimal string (the API never sends money as a JS number) for display.
 * `Intl.NumberFormat` formats strings exactly, so no digit is lost to floating point.
 */
export function formatMoney({
  amount,
  currency,
  locale,
}: {
  amount: string;
  currency: string;
  locale?: string;
}): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount as unknown as number);
  } catch {
    // Custom or crypto codes are not valid ISO currencies for Intl: show the plain decimal and the code.
    return `${amount} ${currency}`;
  }
}
