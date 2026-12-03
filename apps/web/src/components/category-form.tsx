import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { FormError } from '~/components/form-error';
import { Button } from '~/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '~/components/ui/card';
import { Field, FieldLabel } from '~/components/ui/field';
import { Input } from '~/components/ui/input';
import { NativeSelect, NativeSelectOption } from '~/components/ui/native-select';
import { apiSend } from '~/lib/api-client';

import { categoryPath, parentOptions } from '@mt/shared';
import type { CategoryDto } from '@mt/shared';

const DEFAULT_COLOR = '#3b82f6';

interface Props {
  categories: CategoryDto[];
  /** When set the form edits this category instead of adding one. */
  category?: CategoryDto;
  onDone: () => void | Promise<void>;
  onCancel?: () => void;
}

export function CategoryForm({ categories, category, onDone, onCancel }: Props) {
  const id = useId();
  const editing = category !== undefined;
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);

  // The edit form appears on demand, so focus moves into it (WCAG 2.4.3).
  useEffect(() => {
    if (editing) nameField.current?.focus();
  }, [editing]);

  // Only custom, active categories that keep the tree valid (depth, no loops) can be parents.
  const parents = parentOptions(
    categories.filter((c) => c.type === 'custom' && (!c.archived || c.id === category?.parentId)),
    category?.id,
  );

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = {
      name: String(data.get('name')).trim(),
      color: String(data.get('color')),
      parentId: String(data.get('parentId')) || null,
    };
    setError(null);
    setPending(true);
    try {
      if (category) {
        const changed: Record<string, unknown> = {};
        if (body.name !== category.name) changed.name = body.name;
        if (body.color !== category.color) changed.color = body.color;
        if (body.parentId !== category.parentId) changed.parentId = body.parentId;
        if (Object.keys(changed).length > 0) await apiSend('PATCH', `/api/categories/${category.id}`, changed);
      } else {
        await apiSend('POST', '/api/categories', body);
        form.reset();
      }
      await onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="text-lg">
          {editing ? `Edit category ${category.name}` : 'Add category'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="grid max-w-5xl gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field>
            <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
            <Input
              id={`${id}-name`}
              name="name"
              required
              maxLength={255}
              defaultValue={category?.name}
              ref={nameField}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-color`}>Color</FieldLabel>
            <Input
              id={`${id}-color`}
              name="color"
              type="color"
              defaultValue={category?.color ?? DEFAULT_COLOR}
              className="p-1"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-parent`}>Parent category</FieldLabel>
            <NativeSelect id={`${id}-parent`} name="parentId" defaultValue={category?.parentId ?? ''}>
              <NativeSelectOption value="">None (top level)</NativeSelectOption>
              {parents.map((parent) => (
                <NativeSelectOption key={parent.id} value={parent.id}>
                  {categoryPath(parent.id, categories)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <div className="grid gap-4 sm:col-span-2 lg:col-span-4">
            <FormError message={error} />
            <div className="flex gap-2">
              <Button type="submit" variant="outline" disabled={pending}>
                {editing ? 'Save changes' : 'Add category'}
              </Button>
              {onCancel && (
                <Button type="button" variant="outline" onClick={onCancel}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
