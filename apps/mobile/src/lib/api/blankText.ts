/**
 * The API still holds "" where a form once stored an empty field, which the shared
 * schemas refuse. Left in, one such note would keep the whole garage from arriving.
 */
export function withoutBlankText(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutBlankText);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, field]) => typeof field !== 'string' || field.trim() !== '')
      .map(([key, field]) => [key, withoutBlankText(field)]),
  );
}
