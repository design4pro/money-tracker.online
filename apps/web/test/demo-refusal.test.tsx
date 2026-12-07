import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DeleteUserForm } from '~/components/delete-user-form';
import { RestoreBackupForm } from '~/components/restore-backup-form';

describe('a refused control', () => {
  it('shows the restore form disabled, with the reason as visible text its input points at', () => {
    render(<RestoreBackupForm onRestored={() => {}} refusal="Restoring is not available in the demo." />);
    expect(screen.getByLabelText('Backup file')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Restore backup' })).toBeDisabled();
    expect(screen.getByLabelText('Backup file')).toHaveAccessibleDescription('Restoring is not available in the demo.');
    expect(screen.getByRole('button', { name: 'Restore backup' })).toHaveAccessibleDescription(
      'Restoring is not available in the demo.',
    );
  });

  it('shows the delete form disabled even with the email typed', () => {
    render(<DeleteUserForm email="demo@demo.invalid" onDeleted={() => {}} refusal="Deleting is not available." />);
    expect(screen.getByLabelText('Type demo@demo.invalid to confirm')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete my account and data' })).toBeDisabled();
    expect(screen.getByText('Deleting is not available.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Delete my account and data' })).toHaveAccessibleDescription(
      'Deleting is not available.',
    );
  });

  it('leaves both forms usable without a refusal', () => {
    render(
      <>
        <RestoreBackupForm onRestored={() => {}} />
        <DeleteUserForm email="ana@example.com" onDeleted={() => {}} />
      </>,
    );
    expect(screen.getByLabelText('Backup file')).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Restore backup' })).toBeEnabled();
    expect(screen.getByLabelText('Type ana@example.com to confirm')).toBeEnabled();
  });
});
