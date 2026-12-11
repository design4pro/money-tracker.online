import { useId, type Ref } from 'react';
import { FormError } from '~/components/form-error';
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
  max,
  error = null,
  ref,
  className = '',
}: {
  legend: string;
  hint?: string;
  tags: TagDto[];
  selected: string[];
  onToggle: (tagId: string, checked: boolean) => void;
  /** Field name, for a form that reads the ticked ids from its `FormData`. */
  name?: string;
  /** Once this many are ticked, the others are disabled. */
  max?: number;
  /** Why the ticked tags cannot be saved. */
  error?: string | null;
  /** The group, for a form that moves focus to it. */
  ref?: Ref<HTMLFieldSetElement>;
  className?: string;
}) {
  const hintId = useId();
  const fullId = useId();
  const errorId = useId();
  const full = max !== undefined && selected.length >= max;
  const describedBy = [hint && hintId, full && fullId, error && errorId].filter(Boolean).join(' ');
  return (
    <fieldset
      ref={ref}
      tabIndex={-1}
      aria-describedby={describedBy || undefined}
      className={`flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring ${className}`}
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
            disabled={full && !selected.includes(tag.id)}
            onCheckedChange={(checked) => onToggle(tag.id, checked === true)}
          />
          {tag.name}
        </label>
      ))}
      {max !== undefined && (
        // Always present, so a screen reader announces the text when it appears.
        <p id={fullId} role="status" className={full ? 'w-full text-sm text-muted-foreground' : 'sr-only'}>
          {full && `${max} tags are ticked, the most allowed. Untick one to pick another.`}
        </p>
      )}
      {error && (
        <div id={errorId} className="w-full">
          <FormError message={error} />
        </div>
      )}
    </fieldset>
  );
}
