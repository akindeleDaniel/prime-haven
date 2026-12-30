/** Format display-only location labels without repeating equivalent components. */
export function formatPropertyLocation(...parts: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  return parts.flatMap(part => {
    const value = part?.trim();
    if (!value) return [];
    const key = value.toLowerCase();
    if (seen.has(key)) return [];
    seen.add(key);
    return [value];
  }).join(", ");
}
