import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { describe, expect, it } from 'vitest';
import { FormDialog } from '~/components/form-dialog';
import { ConfirmDialog, RowActions } from '~/components/row-actions';

/** Like the edit form: it moves focus to its own field when it mounts. */
function SelfFocusingForm() {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return <input ref={field} aria-label="Amount" />;
}

function ButtonOpener() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Edit account</button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="Edit account">
        <SelfFocusingForm />
      </FormDialog>
    </>
  );
}

function MenuOpener() {
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <RowActions
        name="line Food"
        primary={{ label: 'Edit', icon: Pencil, onSelect: () => setEditing(true) }}
        items={[
          { label: 'Rename', onSelect: () => setEditing(true) },
          { label: 'Delete', icon: Trash2, destructive: true, onSelect: () => setConfirming(true) },
        ]}
      />
      <FormDialog open={editing} onClose={() => setEditing(false)} title="Edit line">
        <SelfFocusingForm />
      </FormDialog>
      <ConfirmDialog
        open={confirming}
        title="Delete line Food?"
        confirmLabel="Delete line"
        onConfirm={() => setConfirming(false)}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

function UrlOpened() {
  const [open, setOpen] = useState(true);
  const add = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={add}>Add transaction</button>
      <FormDialog open={open} onClose={() => setOpen(false)} title="New transaction" returnFocus={add}>
        <SelfFocusingForm />
      </FormDialog>
    </>
  );
}

/** The button that opens the dialog goes away while the dialog is open, like a row deleted from another tab. */
function VanishingOpener() {
  const [open, setOpen] = useState(false);
  const [opener, setOpener] = useState(true);
  const fallback = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={fallback}>Add line</button>
      {opener && <button onClick={() => setOpen(true)}>Edit line Food</button>}
      <FormDialog open={open} onClose={() => setOpen(false)} title="Edit line" returnFocus={fallback}>
        <SelfFocusingForm />
        <button type="button" onClick={() => setOpener(false)}>
          Remove the row
        </button>
      </FormDialog>
    </>
  );
}

describe('dialog focus on close', () => {
  it('returns to the button that opened the dialog, even when the form moved focus', async () => {
    render(<ButtonOpener />);
    const opener = screen.getByRole('button', { name: 'Edit account' });
    await userEvent.click(opener);
    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it('returns to the row menu button when a menu item opened the dialog', async () => {
    render(<MenuOpener />);
    const trigger = screen.getByRole('button', { name: 'More actions for line Food' });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Rename' }));
    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('returns to the row menu button when a confirm is cancelled', async () => {
    render(<MenuOpener />);
    const trigger = screen.getByRole('button', { name: 'More actions for line Food' });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('goes to returnFocus when the opener was removed while the dialog was open', async () => {
    render(<VanishingOpener />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit line Food' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove the row' }));
    expect(screen.queryByRole('button', { name: 'Edit line Food', hidden: true })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add line' })).toHaveFocus());
  });

  it('goes to returnFocus when nothing had focus as the dialog opened', async () => {
    render(<UrlOpened />);
    await waitFor(() => expect(screen.getByLabelText('Amount')).toHaveFocus());
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add transaction' })).toHaveFocus());
  });
});
