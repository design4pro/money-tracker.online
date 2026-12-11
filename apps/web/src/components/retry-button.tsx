import { RotateCw } from 'lucide-react';
import { useState } from 'react';
import { Button } from '~/components/ui/button';

/** "Try again" for data that failed to load: it spins and takes no second click while `onRetry` runs. */
export function RetryButton({ onRetry }: { onRetry: () => void | Promise<void> }) {
  const [retrying, setRetrying] = useState(false);

  async function retry() {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  }

  return (
    <Button type="button" variant="outline" onClick={() => void retry()} disabled={retrying}>
      <RotateCw aria-hidden="true" className={retrying ? 'animate-spin' : undefined} />
      Try again
    </Button>
  );
}
