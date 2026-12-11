import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { LocalDateTime, useLocalDateTime } from '~/components/local-date-time';
import { Button, buttonVariants } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';
import { formatCount } from '~/lib/format';
import { cn } from '~/lib/utils';

import { CSV_IMPORT_FIELDS, CSV_REQUIRED_FIELDS } from '@mt/shared';
import type { CsvColumnMapping, CsvImportField, ImportBatchDto, ImportColumnsDto, ImportProblemDto } from '@mt/shared';

/** How many problems are listed; the file is refused as a whole anyway. */
const SHOWN_PROBLEMS = 50;

/** What the check of a file says the import will do with the names in it. */
interface PreviewCounts {
  newPayees: number;
  newTags: number;
  ignoredPayees: number;
}

interface Props {
  batches: ImportBatchDto[];
  onChanged: () => void | Promise<void>;
}

/** Downloads transactions as CSV and imports them from a CSV file: check first, then import, and undo later. */
export function ImportExportPanel({ batches, onChanged }: Props) {
  const id = useId();
  const [csv, setCsv] = useState<string | null>(null);
  const [checkedRows, setCheckedRows] = useState<number | null>(null);
  const [preview, setPreview] = useState<PreviewCounts | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [mapping, setMapping] = useState<CsvColumnMapping>({});
  const [problems, setProblems] = useState<ImportProblemDto[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setCheckedRows(null);
    setPreview(null);
    setHeaders([]);
    setMapping({});
    setProblems([]);
    setMessage(null);
    setError(null);
    setCsv(file ? await file.text() : null);
  }

  /** Runs a call and reports a failure; a refused file lists its problems instead of one message. */
  async function run(call: () => Promise<void>) {
    setError(null);
    setPending(true);
    try {
      await call();
    } catch (e) {
      const body =
        e instanceof ApiError
          ? (e.body as (Partial<ImportColumnsDto> & { problems?: ImportProblemDto[] }) | null)
          : null;
      if (body?.problems) {
        setProblems(body.problems);
        showColumns(body);
      } else setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  function showColumns({ headers: found, mapping: detected }: Partial<ImportColumnsDto>) {
    if (!found) return;
    setHeaders(found);
    setMapping(detected ?? {});
  }

  function chooseColumn(field: CsvImportField, header: string) {
    setMapping((current) => {
      const { [field]: _removed, ...rest } = current;
      return header === '' ? rest : { ...rest, [field]: header };
    });
    setCheckedRows(null);
    setPreview(null);
  }

  function send(dryRun: boolean) {
    return run(async () => {
      setProblems([]);
      setMessage(null);
      const result = await apiSend<{ rows: number; imported: number } & PreviewCounts & ImportColumnsDto>(
        'POST',
        '/api/import/transactions',
        { csv, dryRun, mapping },
      );
      if (dryRun) {
        setCheckedRows(result.rows);
        const { newPayees, newTags, ignoredPayees } = result;
        setPreview({ newPayees, newTags, ignoredPayees });
        showColumns(result);
        return;
      }
      setMessage(`Imported ${result.imported} transactions.`);
      setCsv(null);
      setCheckedRows(null);
      setHeaders([]);
      setMapping({});
      await onChanged();
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(checkedRows === null);
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="text-lg">
            Export
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="max-w-prose text-sm text-muted-foreground">
            All transactions that are not in the trash, newest first. Transfers between accounts are not included.
          </p>
          <div>
            <a
              href="/api/export/transactions.csv"
              download="transactions.csv"
              className={buttonVariants({ variant: 'outline' })}
            >
              Download transactions CSV
            </a>
          </div>
          <p className="max-w-prose text-sm text-muted-foreground">
            The full backup holds everything in your account (accounts, categories, transactions with their splits,
            tags, payees, budgets, goals and recurring payments) as one JSON file.
          </p>
          <div>
            <a
              href="/api/export/backup.json"
              download="money-tracker-backup.json"
              className={buttonVariants({ variant: 'outline' })}
            >
              Download full backup (JSON)
            </a>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={2} className="text-lg">
            Import
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p id={`${id}-help`} className="mb-4 max-w-prose text-sm text-muted-foreground">
            A CSV file with a header row and the columns <code>date</code> (YYYY-MM-DD), <code>account</code> (an
            existing account name), <code>type</code> (income or expense) and <code>amount</code> (positive, with a
            dot). Optional: <code>currency</code>, <code>category</code> (a name or &quot;Parent / Child&quot;),{' '}
            <code>payee</code> (a name or alias; new names are created unless ignored), <code>tags</code> (separated by
            semicolons; new tags are created) and <code>note</code>. Other columns are ignored. If your file names its
            columns differently, check it and choose the column for each field. At most 500 rows per file. Importing the
            same file twice adds its rows twice; an import can be undone below.
          </p>
          <form onSubmit={handleSubmit} className="grid gap-4">
            <div className="grid max-w-md gap-2">
              <Label htmlFor={`${id}-file`}>CSV file</Label>
              <Input
                id={`${id}-file`}
                type="file"
                accept=".csv,text/csv"
                aria-describedby={`${id}-help`}
                onChange={readFile}
              />
            </div>
            {headers.length > 0 && (
              <fieldset className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-3">
                <legend className="mb-2 font-medium">Columns of the file</legend>
                {CSV_IMPORT_FIELDS.map((field) => {
                  const required = CSV_REQUIRED_FIELDS.includes(field);
                  return (
                    <div key={field} className="grid gap-1">
                      <Label htmlFor={`${id}-col-${field}`}>
                        {field}
                        {required ? ' (required)' : ''}
                      </Label>
                      <NativeSelect
                        id={`${id}-col-${field}`}
                        value={mapping[field] ?? ''}
                        onChange={(event) => chooseColumn(field, event.target.value)}
                      >
                        <NativeSelectOption value="">
                          {required ? 'Choose a column' : 'Detect automatically'}
                        </NativeSelectOption>
                        {headers.map((header, index) => (
                          <NativeSelectOption key={`${header}-${index}`} value={header}>
                            {header}
                          </NativeSelectOption>
                        ))}
                      </NativeSelect>
                    </div>
                  );
                })}
              </fieldset>
            )}
            <div>
              <Button type="submit" variant="outline" disabled={pending || csv === null}>
                {checkedRows === null ? 'Check file' : `Import ${checkedRows} transactions`}
              </Button>
            </div>
          </form>
          <FormError message={error} />
          {checkedRows !== null && (
            <p role="status" className="mt-4">
              The file is fine: {checkedRows} transactions are ready to import
              {preview && (preview.newPayees > 0 || preview.newTags > 0)
                ? `, creating ${preview.newPayees} new payees and ${preview.newTags} new tags`
                : ''}
              .
              {preview && preview.ignoredPayees > 0
                ? ` ${preview.ignoredPayees} payee ${preview.ignoredPayees === 1 ? 'name' : 'names'} ignored.`
                : ''}
            </p>
          )}
          {message && (
            <p role="status" className="mt-4">
              {message}
            </p>
          )}
          {problems.length > 0 && (
            <div role="alert" className="mt-4">
              <p className="font-medium">
                The file was not imported. Fix these {problems.length === 1 ? 'problem' : `${problems.length} problems`}{' '}
                and check it again.
              </p>
              <ul className="mt-2 list-disc pl-6">
                {problems.slice(0, SHOWN_PROBLEMS).map((problem, index) => (
                  <li key={`${problem.row}-${index}`}>
                    Row {problem.row}: {problem.message}
                  </li>
                ))}
              </ul>
              {problems.length > SHOWN_PROBLEMS && <p>And {problems.length - SHOWN_PROBLEMS} more.</p>}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Spans the page's grid of cards, between the import and the cards after it. `min-w-0` keeps the table from
          widening that grid. */}
      <div className="col-span-full min-w-0 @container">
        <h2 className="mb-3 text-lg font-semibold">Earlier imports</h2>
        {batches.length === 0 ? (
          <p className="text-muted-foreground">No imports yet.</p>
        ) : (
          <Table aria-label="Earlier imports" className="table-fixed @max-3xl:block">
            <TableHeader className="@max-3xl:hidden">
              <TableRow>
                <TableHead scope="col">When</TableHead>
                <TableHead scope="col" className="w-28 text-right">
                  Imported
                </TableHead>
                <TableHead scope="col" className="w-28 text-right">
                  Still counted
                </TableHead>
                <TableHead scope="col" className="w-26">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="@max-3xl:block">
              {batches.map((batch) => (
                <BatchRow
                  key={batch.id}
                  batch={batch}
                  pending={pending}
                  onUndo={() =>
                    run(async () => {
                      await apiSend('POST', `/api/import/batches/${batch.id}/undo`);
                      await onChanged();
                    })
                  }
                />
              ))}
            </TableBody>
          </Table>
        )}
      </div>
    </>
  );
}

/**
 * List pattern (DESIGN.md, Tables): below a 48rem container each import has two lines: its time, then the two counts
 * with their labels in caption style. The Undo button sits beside the lines. Below a 20rem container (a 320px phone)
 * three-digit counts do not fit on one line, so "Still counted" moves to a third line.
 */
const LIST_ROW =
  '@max-3xl:grid @max-3xl:grid-cols-[auto_minmax(0,1fr)_auto] @max-3xl:items-center @max-3xl:gap-y-0.5 @max-3xl:px-3 @max-3xl:py-2.5';
const LIST_COUNT =
  '@max-3xl:row-start-2 @max-3xl:p-0 @max-3xl:text-left @max-3xl:text-caption @max-3xl:text-muted-foreground';

/**
 * One earlier import; its time is the reader's local one, which the server cannot know, so it appears on hydration.
 * An import already undone keeps a disabled button that says so.
 */
function BatchRow({ batch, pending, onUndo }: { batch: ImportBatchDto; pending: boolean; onUndo: () => void }) {
  const when = useLocalDateTime(batch.createdAt);
  const undone = batch.active === 0;
  const subject = `import of ${batch.rowCount} transactions${when === null ? '' : ` from ${when}`}`;
  return (
    <TableRow className={LIST_ROW}>
      <TableCell className="@max-3xl:col-span-2 @max-3xl:col-start-1 @max-3xl:row-start-1 @max-3xl:p-0">
        <LocalDateTime value={batch.createdAt} />
      </TableCell>
      <TableCell className={cn('text-right tabular-nums @max-3xl:col-start-1', LIST_COUNT)}>
        <span className="hidden @max-3xl:inline">Imported </span>
        {formatCount(batch.rowCount)}
      </TableCell>
      <TableCell
        className={cn(
          'text-right tabular-nums @max-3xl:col-start-2 @max-xs:col-span-2 @max-xs:col-start-1 @max-xs:row-start-3',
          LIST_COUNT,
        )}
      >
        <span aria-hidden="true" className="hidden px-1.5 @max-3xl:inline @max-xs:hidden">
          ·
        </span>
        <span className="hidden @max-3xl:inline">Still counted </span>
        {formatCount(batch.active)}
      </TableCell>
      <TableCell className="pr-3 text-right @max-3xl:col-start-3 @max-3xl:row-span-2 @max-3xl:row-start-1 @max-3xl:p-0 @max-3xl:pl-2 @max-xs:row-span-3">
        <Button
          variant="outline"
          size="sm"
          disabled={pending || undone}
          aria-label={undone ? `Undone: ${subject}` : `Undo ${subject}`}
          onClick={onUndo}
        >
          {undone ? 'Undone' : 'Undo'}
        </Button>
      </TableCell>
    </TableRow>
  );
}
