import type { Currency } from '../types/planner';

/**
 * Formats a numeric amount using locale-aware currency symbols.
 *
 * @param amount Monetary amount.
 * @param currency ISO currency code.
 * @returns Formatted currency string.
 */
export function formatMoney(amount: number, currency: Currency): string {
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(amount);
  } catch {
    return `${currency} ${Math.round(amount)}`;
  }
}

/**
 * Formats a plain-ASCII money string used in exports (avoids locale-specific glyph issues).
 *
 * @param amount Monetary amount.
 * @param currency ISO currency code.
 * @returns Plain-ASCII currency string.
 */
export function formatMoneyPlain(amount: number, currency: Currency): string {
  return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
}

/**
 * Converts an arbitrary label into a lowercase URL/filename-safe alphanumeric slug.
 *
 * @param value Raw text to slugify.
 * @param maxLength Maximum character length of the resulting slug.
 * @param fallback Fallback string used if slugification produces an empty string.
 * @returns Sanitized slug capped at `maxLength`.
 */
export function toSafeSlug(value: string, maxLength: number, fallback = 'event'): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, maxLength) || fallback
  );
}

/** Shared accessible focus-visible ring class list for interactive controls. */
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2';
