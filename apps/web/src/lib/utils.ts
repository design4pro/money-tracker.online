import { clsx, type ClassValue } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

/** `text-caption` is a font size from tokens.css; without this, merging would drop it in favour of a text colour. */
const twMerge = extendTailwindMerge({ extend: { theme: { text: ['caption'] } } });

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
