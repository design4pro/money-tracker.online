import { FormDialog } from '~/components/form-dialog';
import { Button } from '~/components/ui/button';

interface Props {
  open: boolean;
  onClose: () => void;
  /** Names what needs the recent sign-in. */
  title: string;
  description: string;
  /** Signs the user out and brings them back to the page after they sign in. */
  onSignInAgain: () => void | Promise<void>;
}

/** Asks for a new sign-in when the server refuses an action because the last one is not recent. */
export function SignInAgainDialog({ open, onClose, title, description, onSignInAgain }: Props) {
  return (
    <FormDialog open={open} onClose={onClose} title={title} description={description}>
      <div className="mt-2 flex flex-col gap-2 sm:flex-row-reverse">
        <Button type="button" onClick={() => void onSignInAgain()}>
          Sign in again
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </FormDialog>
  );
}
