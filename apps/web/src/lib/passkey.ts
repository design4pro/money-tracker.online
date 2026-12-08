/**
 * Error codes of a browser passkey prompt that was closed, timed out or replaced by another one. Nothing went wrong
 * that a page should report.
 */
const CANCELLED = new Set(['ERROR_CEREMONY_ABORTED', 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', 'AUTH_CANCELLED']);

export const isPasskeyCancel = (error: object): boolean => CANCELLED.has((error as { code?: string }).code ?? '');
