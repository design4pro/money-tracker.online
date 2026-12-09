import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormDialog } from '~/components/form-dialog';
import { ConfirmDialog } from '~/components/row-actions';

/** Like the Transactions page: the edit dialog's "Unlink" button opens a confirmation that is its sibling. */
function Page() {
  const [editing, setEditing] = useState(true);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <FormDialog open={editing} onClose={() => setEditing(false)} title="Edit transfer">
        <button onClick={() => setConfirming(true)}>Unlink</button>
      </FormDialog>
      <ConfirmDialog
        open={confirming}
        title="Unlink this transfer?"
        confirmLabel="Unlink transfer"
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

/** Waits for `done` without giving up the task, so React's renders scheduled as tasks cannot run in between. */
async function untilWithinTask(done: () => boolean) {
  for (let i = 0; i < 1000 && !done(); i++) await Promise.resolve();
  expect(done()).toBe(true);
}

function pressEscape() {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  );
}

describe('Escape on a dialog opened over another', () => {
  // The confirmation opens outside `act`, so React runs its follow-up renders on its own schedule, as in a browser,
  // and the test can press Escape between them.
  let actEnvironment: unknown;
  beforeEach(() => {
    actEnvironment = Reflect.get(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', false);
  });
  afterEach(() => {
    Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', actEnvironment);
  });

  it('closes the confirmation, not the dialog under it, as soon as the confirmation holds focus', async () => {
    render(<Page />);
    const unlink = screen.getByRole('button', { name: 'Unlink' });
    unlink.focus();
    unlink.click();
    await untilWithinTask(() =>
      Boolean(document.activeElement?.closest('[role="dialog"]')?.textContent?.includes('Unlink this transfer?')),
    );

    pressEscape();

    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Unlink this transfer?' })).toBeNull());
    expect(screen.getByRole('dialog', { name: 'Edit transfer' })).toBeInTheDocument();
    await waitFor(() => expect(unlink).toHaveFocus());
  });
});
