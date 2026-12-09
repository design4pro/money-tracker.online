import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', async (importActual) => ({
  ...(await importActual<typeof import('~/lib/api-client')>()),
  apiSend: (...args: unknown[]) => apiSend(...args),
}));

import { BulkActions } from '~/components/bulk-actions';
import { ApiError } from '~/lib/api-client';

import type { TransactionGroupDto } from '@mt/shared';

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

const trip: TransactionGroupDto = {
  id: 'g1',
  name: 'Trip',
  note: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  dateFrom: null,
  dateTo: null,
  summary: { count: 3, income: '0', expense: '0', net: '0', transfers: '0' },
};

describe('BulkActions groups', () => {
  beforeEach(() => apiSend.mockReset());

  it('puts the ticked rows into a new group with its name and note', async () => {
    apiSend.mockResolvedValue({});
    const onDone = vi.fn();
    render(<BulkActions ids={['tx-1', 'tx-2']} categories={[]} groups={[trip]} onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add to group' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add to group' });
    await userEvent.type(within(dialog).getByLabelText('Name'), ' Flat ');
    await userEvent.type(within(dialog).getByLabelText('Note'), 'Paint');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to group' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transaction-groups', {
      name: 'Flat',
      note: 'Paint',
      transactionIds: ['tx-1', 'tx-2'],
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Added to the new group "Flat".');
    expect(onDone).toHaveBeenCalled();
  });

  it('adds to an existing group, and shows a refusal inside the dialog', async () => {
    apiSend.mockRejectedValueOnce(
      new ApiError('Request failed (409)', 409, 'already_in_group', { groups: [{ id: 'g2', name: 'Flat' }] }),
    );
    render(<BulkActions ids={['tx-1']} categories={[]} groups={[trip]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add to group' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add to group' });
    await userEvent.selectOptions(within(dialog).getByLabelText('Group'), 'g1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to group' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transaction-groups/g1/add', { transactionIds: ['tx-1'] });
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Already in another group: Flat. Remove them from it first.',
    );
  });

  it('offers Remove from group only while the list is filtered by a group', () => {
    const { rerender } = render(<BulkActions ids={['tx-1']} categories={[]} groups={[trip]} onDone={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Remove from group' })).not.toBeInTheDocument();
    rerender(<BulkActions ids={['tx-1']} categories={[]} groups={[trip]} groupId="g1" onDone={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Remove from group' })).toBeInTheDocument();
  });

  it('asks before a removal that deletes the group, then resends it with force', async () => {
    apiSend
      .mockRejectedValueOnce(new ApiError('Request failed (409)', 409, 'group_would_dissolve', { remaining: 1 }))
      .mockResolvedValueOnce({ dissolved: true });
    const onDissolved = vi.fn();
    const onDone = vi.fn();
    render(
      <BulkActions
        ids={['tx-1', 'tx-2']}
        categories={[]}
        groups={[trip]}
        groupId="g1"
        onDissolved={onDissolved}
        onDone={onDone}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Remove from group' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/transaction-groups/g1/remove', {
      transactionIds: ['tx-1', 'tx-2'],
    });
    const confirm = await screen.findByRole('dialog', { name: 'Delete group "Trip"?' });
    expect(confirm).toHaveTextContent(
      'This leaves fewer than 2 transactions, so the group will be deleted. Its transactions stay.',
    );
    await userEvent.click(within(confirm).getByRole('button', { name: 'Delete group' }));
    expect(apiSend).toHaveBeenLastCalledWith('POST', '/api/transaction-groups/g1/remove', {
      transactionIds: ['tx-1', 'tx-2'],
      force: true,
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Group deleted. Its transactions stay.');
    expect(onDissolved).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows another refusal of a removal as an error', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (422)', 422, 'not_in_group', {}));
    render(<BulkActions ids={['tx-1']} categories={[]} groups={[trip]} groupId="g1" onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove from group' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Some of these transactions are not in this group.');
  });
});

describe('BulkActions trackers', () => {
  beforeEach(() => apiSend.mockReset());

  const tracker = (id: string, name: string, archived = false) =>
    ({ id, name, archived, autoAdd: false }) as unknown as import('@mt/shared').TrackerDto;

  it('hand-picks the ticked rows into a tracker, offering only the trackers not archived', async () => {
    apiSend.mockResolvedValue({ processed: 2 });
    const onDone = vi.fn();
    render(
      <BulkActions
        ids={['tx-1', 'tx-2']}
        categories={[]}
        trackers={[tracker('t1', 'Trip'), tracker('t2', 'Old', true), tracker('t3', 'Groceries')]}
        onDone={onDone}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Add to tracker' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add to tracker' });
    const select = within(dialog).getByLabelText('Tracker');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Trip', 'Groceries']);
    await userEvent.selectOptions(select, 't3');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to tracker' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/trackers/t3/add', { transactionIds: ['tx-1', 'tx-2'] });
    expect(await screen.findByRole('status')).toHaveTextContent('Added to the tracker "Groceries".');
    expect(onDone).toHaveBeenCalled();
  });

  it('explains a transfer refusal inside the dialog', async () => {
    apiSend.mockRejectedValueOnce(new ApiError('Request failed (422)', 422, 'transfer_not_allowed'));
    render(<BulkActions ids={['tx-1']} categories={[]} trackers={[tracker('t1', 'Trip')]} onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add to tracker' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add to tracker' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add to tracker' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Transfers cannot be added to a tracker. Untick them and try again.',
    );
  });

  it('offers Remove from tracker only while the list is filtered by a tracker, and sends it', async () => {
    apiSend.mockResolvedValue({ processed: 1 });
    const trackers = [tracker('t1', 'Trip')];
    const { rerender } = render(<BulkActions ids={['tx-1']} categories={[]} trackers={trackers} onDone={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Remove from tracker' })).not.toBeInTheDocument();
    rerender(<BulkActions ids={['tx-1']} categories={[]} trackers={trackers} trackerId="t1" onDone={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove from tracker' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/trackers/t1/remove', { transactionIds: ['tx-1'] });
    expect(await screen.findByRole('status')).toHaveTextContent('Removed from the tracker.');
  });
});
