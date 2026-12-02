// JSON values (phase 2, T2.4 #4).

/**
 * @param value Any value.
 * @return Whether it is a plain JSON object (not an array).
 */
export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
