/** Fills a reading into a form, but not over what was typed while it was being read. */
export function withReading<Values extends object>(
  current: Values,
  before: Values,
  reading: Partial<NoInfer<Values>>,
): Values {
  const untouched = Object.entries(reading).filter(
    ([field]) => current[field as keyof Values] === before[field as keyof Values],
  );
  return { ...current, ...Object.fromEntries(untouched) };
}
