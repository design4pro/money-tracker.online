import type { RecurringPaymentDto } from '@mt/shared';

/** "Every month", "Every 2 weeks". */
export function scheduleText({ unit, interval }: Pick<RecurringPaymentDto, 'unit' | 'interval'>): string {
  return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
}
