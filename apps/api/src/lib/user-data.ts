import { eq, inArray } from 'drizzle-orm';

import { schema } from '@mt/db';
import { cleanPreferences } from '@mt/shared/preferences';

import type { Db } from './db';

export const BACKUP_FORMAT = 'money-tracker-backup';
export const BACKUP_VERSION = 1;

/**
 * Everything a user owns, as plain rows. Child tables without their own `user_id` are read through their parent, so
 * only this user's rows are returned. Dates serialize as ISO strings; money stays a decimal string.
 */
export async function exportUserData(db: Db, userId: string) {
  const s = schema;
  const [
    accounts,
    categories,
    transactions,
    splits,
    payees,
    aliases,
    tags,
    lines,
    lineCategories,
    goals,
    groups,
    templates,
    trackers,
    automations,
  ] = await Promise.all([
    db.select().from(s.accounts).where(eq(s.accounts.userId, userId)),
    db.select().from(s.categories).where(eq(s.categories.userId, userId)),
    db.select().from(s.transactions).where(eq(s.transactions.userId, userId)),
    db.select().from(s.transactionSplits).where(eq(s.transactionSplits.userId, userId)),
    db.select().from(s.payees).where(eq(s.payees.userId, userId)),
    db.select().from(s.payeeAliases).where(eq(s.payeeAliases.userId, userId)),
    db.select().from(s.tags).where(eq(s.tags.userId, userId)),
    db.select().from(s.budgetLines).where(eq(s.budgetLines.userId, userId)),
    db.select().from(s.budgetLineCategories).where(eq(s.budgetLineCategories.userId, userId)),
    db.select().from(s.goals).where(eq(s.goals.userId, userId)),
    db.select().from(s.transactionGroups).where(eq(s.transactionGroups.userId, userId)),
    db.select().from(s.transactionTemplates).where(eq(s.transactionTemplates.userId, userId)),
    db.select().from(s.trackers).where(eq(s.trackers.userId, userId)),
    db.select().from(s.transactionAutomations).where(eq(s.transactionAutomations.userId, userId)),
  ]);
  const [
    recurring,
    resolutions,
    batches,
    settings,
    currencies,
    lineGroups,
    monthNotes,
    dismissals,
    refundLinks,
    ignoredNames,
  ] = await Promise.all([
    db.select().from(s.recurringPayments).where(eq(s.recurringPayments.userId, userId)),
    db.select().from(s.recurringCandidateResolutions).where(eq(s.recurringCandidateResolutions.userId, userId)),
    db.select().from(s.importBatches).where(eq(s.importBatches.userId, userId)),
    db.select().from(s.userSettings).where(eq(s.userSettings.userId, userId)),
    db.select().from(s.userCurrencies).where(eq(s.userCurrencies.userId, userId)),
    db.select().from(s.budgetLineGroups).where(eq(s.budgetLineGroups.userId, userId)),
    db.select().from(s.budgetMonthNotes).where(eq(s.budgetMonthNotes.userId, userId)),
    db.select().from(s.transferSuggestionDismissals).where(eq(s.transferSuggestionDismissals.userId, userId)),
    db.select().from(s.refundLinks).where(eq(s.refundLinks.userId, userId)),
    db.select().from(s.payeeIgnoredNames).where(eq(s.payeeIgnoredNames.userId, userId)),
  ]);

  const through = async <T>(ids: string[], read: (chunk: string[]) => Promise<T[]>): Promise<T[]> => {
    const rows: T[] = [];
    for (let i = 0; i < ids.length; i += CHUNK) rows.push(...(await read(ids.slice(i, i + CHUNK))));
    return rows;
  };
  const [
    balances,
    categoryTags,
    transactionTags,
    templateTags,
    groupItems,
    assignments,
    lineNotes,
    goalAccounts,
    batchTransactions,
    trackerCategories,
    trackerTransactions,
  ] = await Promise.all([
    through(
      accounts.map((a) => a.id),
      (ids) => db.select().from(s.balances).where(inArray(s.balances.accountId, ids)),
    ),
    through(
      categories.map((c) => c.id),
      (ids) => db.select().from(s.categoryTags).where(inArray(s.categoryTags.categoryId, ids)),
    ),
    through(
      tags.map((t) => t.id),
      (ids) => db.select().from(s.transactionTags).where(inArray(s.transactionTags.tagId, ids)),
    ),
    through(
      templates.map((t) => t.id),
      (ids) => db.select().from(s.transactionTemplateTags).where(inArray(s.transactionTemplateTags.templateId, ids)),
    ),
    through(
      groups.map((g) => g.id),
      (ids) => db.select().from(s.transactionGroupItems).where(inArray(s.transactionGroupItems.groupId, ids)),
    ),
    through(
      lines.map((l) => l.id),
      (ids) => db.select().from(s.budgetAssignments).where(inArray(s.budgetAssignments.lineId, ids)),
    ),
    through(
      lines.map((l) => l.id),
      (ids) => db.select().from(s.budgetLineNotes).where(inArray(s.budgetLineNotes.lineId, ids)),
    ),
    through(
      goals.map((g) => g.id),
      (ids) => db.select().from(s.goalAccounts).where(inArray(s.goalAccounts.goalId, ids)),
    ),
    through(
      batches.map((b) => b.id),
      (ids) => db.select().from(s.importBatchTransactions).where(inArray(s.importBatchTransactions.batchId, ids)),
    ),
    through(
      trackers.map((t) => t.id),
      (ids) => db.select().from(s.trackerCategories).where(inArray(s.trackerCategories.trackerId, ids)),
    ),
    through(
      trackers.map((t) => t.id),
      (ids) => db.select().from(s.trackerTransactions).where(inArray(s.trackerTransactions.trackerId, ids)),
    ),
  ]);

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      settings: settings[0] ? { ...settings[0], preferences: exportedPreferences(settings[0].preferences) } : null,
      currencies,
      accounts,
      balances,
      categories,
      payees,
      payeeAliases: aliases,
      payeeIgnoredNames: ignoredNames,
      tags,
      categoryTags,
      transactions,
      transactionTags,
      transactionSplits: splits,
      transferSuggestionDismissals: dismissals,
      refundLinks,
      transactionGroups: groups,
      transactionGroupItems: groupItems,
      transactionTemplates: templates,
      transactionTemplateTags: templateTags,
      trackers,
      trackerCategories,
      trackerTransactions,
      transactionAutomations: automations,
      budgetLineGroups: lineGroups,
      budgetLines: lines,
      budgetLineCategories: lineCategories,
      budgetAssignments: assignments,
      budgetMonthNotes: monthNotes,
      budgetLineNotes: lineNotes,
      goals,
      goalAccounts,
      recurringPayments: recurring,
      recurringCandidateResolutions: resolutions,
      importBatches: batches,
      importBatchTransactions: batchTransactions,
    },
  };
}

/** The stored preferences text as an object; `{}` when it does not parse (the same lenient read as restore). */
function exportedPreferences(stored: string): Record<string, unknown> {
  try {
    return cleanPreferences(JSON.parse(stored));
  } catch {
    return {};
  }
}

/** Keeps the `IN (...)` list within D1's bound-parameter limit. */
const CHUNK = 90;

/**
 * Permanently removes the user and everything they own in one atomic batch. Child rows go with their parents
 * (cascade), so a failure leaves the data untouched and a success leaves nothing behind. Must run inside the user's
 * ledger object so no ledger write interleaves.
 */
export async function deleteUserData(db: Db, userId: string, email: string): Promise<void> {
  const s = schema;
  await db.batch([
    // Transactions first: they reference accounts, categories and payees.
    db.delete(s.transactions).where(eq(s.transactions.userId, userId)),
    db.delete(s.transactionGroups).where(eq(s.transactionGroups.userId, userId)),
    // Tracker categories and links go with their trackers (cascade).
    db.delete(s.trackers).where(eq(s.trackers.userId, userId)),
    db.delete(s.transactionTemplates).where(eq(s.transactionTemplates.userId, userId)),
    db.delete(s.transactionAutomations).where(eq(s.transactionAutomations.userId, userId)),
    db.delete(s.importBatches).where(eq(s.importBatches.userId, userId)),
    db.delete(s.recurringPayments).where(eq(s.recurringPayments.userId, userId)),
    db.delete(s.recurringCandidateResolutions).where(eq(s.recurringCandidateResolutions.userId, userId)),
    db.delete(s.goals).where(eq(s.goals.userId, userId)),
    // Line notes and assignments go with their lines (cascade).
    db.delete(s.budgetLines).where(eq(s.budgetLines.userId, userId)),
    db.delete(s.budgetLineGroups).where(eq(s.budgetLineGroups.userId, userId)),
    db.delete(s.budgetMonthNotes).where(eq(s.budgetMonthNotes.userId, userId)),
    db.delete(s.accounts).where(eq(s.accounts.userId, userId)),
    db.delete(s.categories).where(eq(s.categories.userId, userId)),
    db.delete(s.payees).where(eq(s.payees.userId, userId)),
    db.delete(s.payeeIgnoredNames).where(eq(s.payeeIgnoredNames.userId, userId)),
    db.delete(s.tags).where(eq(s.tags.userId, userId)),
    db.delete(s.userCurrencies).where(eq(s.userCurrencies.userId, userId)),
    db.delete(s.userSettings).where(eq(s.userSettings.userId, userId)),
    db.delete(s.verification).where(eq(s.verification.identifier, email)),
    // Sessions, linked sign-in methods and passkeys go with the user (cascade).
    db.delete(s.user).where(eq(s.user.id, userId)),
  ]);
}
