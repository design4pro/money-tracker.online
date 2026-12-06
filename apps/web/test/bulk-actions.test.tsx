import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', () => ({ apiSend: (...args: unknown[]) => apiSend(...args) }));

import { BulkActions } from '~/components/bulk-actions';

const skippedOne = { processed: 2, skipped: ['tx-3'] };

function setup(trashed = false) {
  render(<BulkActions ids={['tx-1', 'tx-2', 'tx-3']} trashed={trashed} categories={[]} onDone={vi.fn()} />);
}

describe('BulkActions skipped message', () => {
  beforeEach(() => apiSend.mockReset());

  it('does not mention transfers when restore skips rows', async () => {
    apiSend.mockResolvedValue(skippedOne);
    setup(true);
    await userEvent.click(screen.getByRole('button', { name: 'Restore selected' }));
    expect(await screen.findByRole('status')).toHaveTextContent('2 changed, 1 skipped.');
    expect(screen.getByRole('status')).not.toHaveTextContent(/transfer/i);
  });

  it('does not mention transfers when trash skips rows', async () => {
    apiSend.mockResolvedValue(skippedOne);
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Trash selected' }));
    expect(await screen.findByRole('status')).toHaveTextContent('2 changed, 1 skipped.');
    expect(screen.getByRole('status')).not.toHaveTextContent(/transfer/i);
  });

  it('does not mention transfers when permanent delete skips rows', async () => {
    apiSend.mockResolvedValue(skippedOne);
    setup(true);
    await userEvent.click(screen.getByRole('button', { name: 'Delete permanently' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    expect(await screen.findByRole('status')).toHaveTextContent('2 changed, 1 skipped.');
    expect(screen.getByRole('status')).not.toHaveTextContent(/transfer/i);
  });

  it('explains transfers when an update skips rows', async () => {
    apiSend.mockResolvedValue(skippedOne);
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Set category' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      '2 changed, 1 skipped. Transfers are changed from the transfer itself.',
    );
  });
});
