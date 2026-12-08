import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import type { FeatureCardContent } from '~/lib/site-content';

import { FeatureIcon } from './FeatureIcon';

export function FeatureCard({ icon, title, text }: FeatureCardContent) {
  return (
    <Card>
      <CardHeader>
        {icon && <FeatureIcon name={icon} />}
        {title && <CardTitle className="text-lg">{title}</CardTitle>}
      </CardHeader>
      {text && (
        <CardContent>
          <p className="text-muted-foreground text-pretty">{text}</p>
        </CardContent>
      )}
    </Card>
  );
}
