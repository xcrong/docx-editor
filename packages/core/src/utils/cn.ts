/**
 * Class-name merger.
 *
 * Canonical implementation shared by the React and Vue adapters.
 * Previously the React adapter wrapped clsx while the Vue adapter
 * carried a hand-rolled equivalent; both had identical observable
 * behavior for every call pattern used in the codebase (strings,
 * arrays, conditional objects, false/undefined from &&).
 * The zero-dependency version below is the single source of truth,
 * keeping both bundles free of the extra dependency.
 *
 * @public
 */
export type ClassValue =
  | string
  | number
  | null
  | undefined
  | false
  | ClassValue[]
  | Record<string, boolean | undefined | null>;

export function cn(...inputs: ClassValue[]): string {
  const out: string[] = [];
  for (const v of inputs) flatten(v, out);
  return out.join(' ');
}

function flatten(value: ClassValue, out: string[]): void {
  if (!value) return;
  if (typeof value === 'string' || typeof value === 'number') {
    out.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const v of value) flatten(v, out);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, on] of Object.entries(value)) {
      if (on) out.push(k);
    }
  }
}
