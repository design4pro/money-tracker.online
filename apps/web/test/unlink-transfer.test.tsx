import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const apiSend = vi.fn();
vi.mock('~/lib/api-client', () => ({ apiSend: (...args: unknown[]) => apiSend(...args) }));

import { useUnlinkTransfer } from '~/components/unlink-transfer-dialog';

function Page({ onDone }: { onDone: () => void }) {
  const unlink = useUnlinkTransfer({ onDone });
  return (
    <>
      <button onClick={() => unlink.open('t1')}>Start</button>
      {unlink.dialog}
    </>
  );
}

async function open() {
  const onDone = vi.fn();
  render(<Page onDone={onDone} />);
  await userEvent.click(screen.getByRole('button', { name: 'Start' }));
  return { onDone, dialog: screen.getByRole('dialog', { name: 'Unlink this transfer?' }) };
}

describe('unlinking a transfer', () => {
  beforeEach(() => {
    apiSend.mockReset();
  });

  it('says what happens and sends nothing until confirmed', async () => {
    const { dialog } = await open();
    expect(dialog).toHaveAccessibleDescription(
      'The two transactions are kept as an ordinary expense and income, each with its own amount, date and note.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(apiSend).not.toHaveBeenCalled();
  });

  it('unlinks on confirmation, closes and reloads', async () => {
    apiSend.mockResolvedValue({});
    const { onDone } = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Unlink transfer' }));
    expect(apiSend).toHaveBeenCalledWith('POST', '/api/transfers/t1/unlink');
    expect(onDone).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the dialog open with the server refusal, and forgets it the next time', async () => {
    const refusal = 'a transfer in the trash cannot be unlinked; restore it first';
    apiSend.mockRejectedValue(new Error(refusal));
    const { onDone, dialog } = await open();
    await userEvent.click(screen.getByRole('button', { name: 'Unlink transfer' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(refusal);
    expect(dialog).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
