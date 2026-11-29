/**
 * Extract the primary family from a CSS font-family fallback stack.
 *
 * Canonical implementation shared by the React and Vue adapters
 * (both previously carried byte-identical copies). Handles quoted
 * families and commas inside quotes.
 *
 * @public
 */
export function getPrimaryFontFamily(fontFamily: string): string {
  const trimmed = fontFamily.trim();
  if (!trimmed) return '';

  let quote: '"' | "'" | null = null;
  let first = '';

  for (const char of trimmed) {
    if ((char === '"' || char === "'") && quote === null) {
      quote = char;
      first += char;
      continue;
    }

    if (char === quote) {
      quote = null;
      first += char;
      continue;
    }

    if (char === ',' && quote === null) {
      break;
    }

    first += char;
  }

  return first.trim().replace(/^['"]|['"]$/g, '');
}
