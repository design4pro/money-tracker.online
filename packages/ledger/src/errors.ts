export class NotFoundError extends Error {}
export class ValidationError extends Error {}
/** The compare-and-set on `accounts.version` kept losing: another writer is hammering the same account. */
export class ConcurrencyError extends Error {}
