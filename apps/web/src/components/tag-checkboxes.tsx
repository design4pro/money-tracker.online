import { useId } from 'react';
import { Checkbox } from '~/components/ui/checkbox';

import type { TagDto } from '@mt/shared';

/** A named group with one checkbox per tag. */
export function TagCheckboxes({
  legend,
  hint,
  tags,
  selected,
  onToggle,
  name,
  className = '',
}: {
  legend: string;
  hint?: string;
  tags: TagDto[];
  selected: string[];
  onToggle: (tagId: string, checked: boolean) => void;
  /** Field name, for a form that reads the ticked ids from its `FormData`. */
  name?: string;
  className?: string;
}) {
  const hintId = useId();
  return (
    <fieldset
      aria-describedby={hint ? hintId : undefined}
      className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 ${className}`}
    >
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      {hint && (
        <p id={hintId} className="w-full text-sm text-muted-foreground">
          {hint}
        </p>
      )}
      {tags.map((tag) => (
        <label key={tag.id} className="flex min-w-0 items-center gap-2 text-sm wrap-anywhere pointer-coarse:min-h-11">
          <Checkbox
            name={name}
            value={tag.id}
            checked={selected.includes(tag.id)}
            onCheckedChange={(checked) => onToggle(tag.id, checked === true)}
          />
          {tag.name}
        </label>
      ))}
    </fieldset>
  );
}
