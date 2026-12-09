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

/** Shared accessible focus-visible ring class list for interactive controls. */
export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2';
