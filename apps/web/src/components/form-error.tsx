import { Alert } from '~/components/ui/alert';

export function FormError({ message }: { message: string | null }) {
  return message ? <Alert>{message}</Alert> : null;
}
