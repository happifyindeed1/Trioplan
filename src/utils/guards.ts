import { VALID_CURRENCIES } from '../constants/config';
import type { Currency } from '../types/planner';

/**
 * Checks whether an unknown value is a non-null plain object (not an array).
 *
 * @param value Unknown value to inspect.
 * @returns True if value is a plain object record.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks whether a string is one of the supported TrioPlan ISO currency codes.
 *
 * @param value Candidate currency code string.
 * @returns True if value is a valid {@link Currency}.
 */
export function isCurrency(value: string): value is Currency {
  return (VALID_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Checks whether an unknown thrown value represents a Fetch AbortError.
 *
 * @param err Caught error or rejection value.
 * @returns True if err is an object with `name === 'AbortError'`.
 */
export function isAbortError(err: unknown): boolean {
  return isPlainObject(err) && err.name === 'AbortError';
}
