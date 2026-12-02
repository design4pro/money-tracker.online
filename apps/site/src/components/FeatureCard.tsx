import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import type { IconName } from '~/content/home';

import { FeatureIcon } from './FeatureIcon';

export function FeatureCard({ icon, title, text }: { icon: IconName; title: string; text: string }) {
  return (
    <Card>
      <CardHeader>
        <FeatureIcon name={icon} />
        <CardTitle className="text-lg">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-muted-foreground text-pretty">{text}</p>
      </CardContent>
    </Card>
  );
}
