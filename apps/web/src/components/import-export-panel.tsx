import { useId, useState, type ChangeEvent, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button, buttonVariants } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Input } from '~/components/ui/input';
import { Label } from '~/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '~/components/ui/table';
import { ApiError, apiSend } from '~/lib/api-client';

import type { ImportBatchDto, ImportProblemDto } from '@mt/shared';

/** How many problems are listed; the file is refused as a whole anyway. */
const SHOWN_PROBLEMS = 50;

interface Props {
  batches: ImportBatchDto[];
  onChanged: () => void | Promise<void>;
}

/** Downloads transactions as CSV and imports them from a CSV file: check first, then import, and undo later. */
export function ImportExportPanel({ batches, onChanged }: Props) {
  const id = useId();
  const [csv, setCsv] = useState<string | null>(null);
  const [checkedRows, setCheckedRows] = useState<number | null>(null);
  const [problems, setProblems] = useState<ImportProblemDto[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function readFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    setCheckedRows(null);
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
      const list = e instanceof ApiError ? (e.body as { problems?: ImportProblemDto[] } | null)?.problems : undefined;
      if (list) setProblems(list);
      else setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  function send(dryRun: boolean) {
    return run(async () => {
      setProblems([]);
      setMessage(null);
      const result = await apiSend<{ rows: number; imported: number }>('POST', '/api/import/transactions', {
        csv,
        dryRun,
      });
      if (dryRun) {
        setCheckedRows(result.rows);
        return;
      }
      setMessage(`Imported ${result.imported} transactions.`);
      setCsv(null);
      setCheckedRows(null);
      await onChanged();
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(checkedRows === null);
  }

  return (
    <>
      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">Export</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <p className="text-sm text-muted-foreground">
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
          <p className="text-sm text-muted-foreground">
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

      <Card className="mb-6">
        <CardHeader>
          <CardTitle className="text-lg">Import</CardTitle>
        </CardHeader>
        <CardContent>
          <p id={`${id}-help`} className="mb-4 text-sm text-muted-foreground">
            A CSV file with a header row and the columns <code>date</code> (YYYY-MM-DD), <code>account</code> (an
            existing account name), <code>type</code> (income or expense) and <code>amount</code> (positive, with a
            dot). Optional: <code>category</code> (a name or &quot;Parent / Child&quot;) and <code>note</code>. Other
            columns are ignored. At most 500 rows per file. Importing the same file twice adds its rows twice; an import
            can be undone below.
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
            <div>
              <Button type="submit" disabled={pending || csv === null}>
                {checkedRows === null ? 'Check file' : `Import ${checkedRows} transactions`}
              </Button>
            </div>
          </form>
          <FormError message={error} />
          {checkedRows !== null && (
            <p role="status" className="mt-4">
              The file is fine: {checkedRows} transactions are ready to import.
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

      <h2 className="mb-3 text-lg font-semibold">Earlier imports</h2>
      {batches.length === 0 ? (
        <p className="text-muted-foreground">No imports yet.</p>
      ) : (
        <Table aria-label="Earlier imports">
          <TableHeader>
            <TableRow>
              <TableHead scope="col">When</TableHead>
              <TableHead scope="col" className="text-right">
                Transactions
              </TableHead>
              <TableHead scope="col" className="text-right">
                Still counted
              </TableHead>
              <TableHead scope="col">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {batches.map((batch) => (
              <TableRow key={batch.id}>
                <TableCell>{new Date(batch.createdAt).toLocaleString()}</TableCell>
                <TableCell className="text-right tabular-nums">{batch.rowCount}</TableCell>
                <TableCell className="text-right tabular-nums">{batch.active}</TableCell>
                <TableCell>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={pending || batch.active === 0}
                    aria-label={`Undo import of ${batch.rowCount} transactions from ${new Date(batch.createdAt).toLocaleString()}`}
                    onClick={() =>
                      run(async () => {
                        await apiSend('POST', `/api/import/batches/${batch.id}/undo`);
                        await onChanged();
                      })
                    }
                  >
                    Undo
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </>
  );
}
