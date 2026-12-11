export function envNumber(
  name: string,
  fallback: number,
  options: { min?: number; integer?: boolean } = {},
): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;
  const value = Number(raw);
  const min = options.min ?? Number.NEGATIVE_INFINITY;
  const validInteger = !options.integer || Number.isInteger(value);
  if (
    raw.trim() === "" ||
    !Number.isFinite(value) ||
    !validInteger ||
    value < min
  ) {
    throw new Error(`Invalid ${name}: "${raw}"`);
  }
  return value;
}
