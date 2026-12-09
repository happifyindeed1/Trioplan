import type { Currency } from '../types/planner';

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

/** Plain-ASCII money string used in exports (avoids locale-specific glyph issues). */
export function formatMoneyPlain(amount: number, currency: Currency): string {
  return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
}

export const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-700 focus-visible:ring-offset-2';
