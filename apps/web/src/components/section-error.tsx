import { RotateCw } from 'lucide-react';
import { useState } from 'react';
import { Alert, AlertDescription } from '~/components/ui/alert';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';

interface Props {
  /** The section's heading. */
  title: string;
  /** Names the missing data in the sentence, such as "Your passkeys". */
  what: string;
  /** Reloads the page's data. */
  onRetry: () => void | Promise<void>;
}

/** Stands in for one section of a page whose data could not be read, while the other sections keep working. */
export function SectionError({ title, what, onRetry }: Props) {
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
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid justify-items-start gap-4">
        <Alert variant="destructive">
          <AlertDescription>{what} could not be loaded. Try again in a moment.</AlertDescription>
        </Alert>
        <Button type="button" variant="outline" onClick={() => void retry()} disabled={retrying}>
          <RotateCw aria-hidden="true" className={retrying ? 'animate-spin' : undefined} />
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}
