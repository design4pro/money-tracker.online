import { Alert, AlertDescription } from '~/components/ui/alert';

export function FormError({ message }: { message: string | null }) {
  return message ? (
    <Alert variant="destructive">
      <AlertDescription className="text-destructive">{message}</AlertDescription>
    </Alert>
  ) : null;
}
