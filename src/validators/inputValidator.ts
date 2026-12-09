import type { Currency, EventInput } from '../types/planner';

const VALID_CURRENCIES: readonly Currency[] = ['INR', 'USD', 'EUR', 'GBP'];
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const MIN_EVENT_TYPE_LENGTH = 3;
const MAX_EVENT_TYPE_LENGTH = 120;
const MIN_BUDGET = 100;
const MAX_BUDGET = 100_000_000;
const MIN_GUESTS = 1;
const MAX_GUESTS = 50_000;
const MAX_NOTES_LENGTH = 300;

export type InputValidationResult =
  | { valid: true; data: EventInput }
  | { valid: false; errors: Record<string, string> };

/**
 * Strips HTML angle brackets and trims surrounding whitespace to prevent XSS payloads.
 */
export function sanitizeString(value: string): string {
  return value.replace(/[<>]/g, '').trim();
}

function isValidCalendarDate(dateStr: string): boolean {
  if (!DATE_PATTERN.test(dateStr)) {
    return false;
  }
  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return (
    utcDate.getUTCFullYear() === year &&
    utcDate.getUTCMonth() === month - 1 &&
    utcDate.getUTCDate() === day
  );
}

/**
 * Pure validator and sanitizer for incoming event planning input.
 */
export function validateEventInput(raw: unknown): InputValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return {
      valid: false,
      errors: { _form: 'Input must be a JSON object.' },
    };
  }

  const record = raw as Record<string, unknown>;
  const errors: Record<string, string> = {};

  // eventType
  let eventType = '';
  if (typeof record.eventType !== 'string') {
    errors.eventType = 'Event type is required and must be a string.';
  } else {
    eventType = sanitizeString(record.eventType);
    if (eventType.length < MIN_EVENT_TYPE_LENGTH || eventType.length > MAX_EVENT_TYPE_LENGTH) {
      errors.eventType = `Event type must be between ${MIN_EVENT_TYPE_LENGTH} and ${MAX_EVENT_TYPE_LENGTH} characters.`;
    }
  }

  // date
  let date = '';
  if (typeof record.date !== 'string') {
    errors.date = 'Date is required in YYYY-MM-DD format.';
  } else {
    date = sanitizeString(record.date);
    if (!isValidCalendarDate(date)) {
      errors.date = 'Date must be a valid calendar date in YYYY-MM-DD format.';
    }
  }

  // budget
  const budget = record.budget;
  if (
    typeof budget !== 'number' ||
    !Number.isFinite(budget) ||
    budget < MIN_BUDGET ||
    budget > MAX_BUDGET
  ) {
    errors.budget = `Budget must be a finite number between ${MIN_BUDGET} and ${MAX_BUDGET}.`;
  }

  // guests
  const guests = record.guests;
  if (
    typeof guests !== 'number' ||
    !Number.isInteger(guests) ||
    guests < MIN_GUESTS ||
    guests > MAX_GUESTS
  ) {
    errors.guests = `Guests must be an integer between ${MIN_GUESTS} and ${MAX_GUESTS}.`;
  }

  // currency (defaults to 'INR' if omitted or empty)
  let currency: Currency = 'INR';
  if (record.currency !== undefined && record.currency !== null && record.currency !== '') {
    if (typeof record.currency !== 'string') {
      errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
    } else {
      const sanitizedCurrency = sanitizeString(record.currency);
      if (sanitizedCurrency === '') {
        currency = 'INR';
      } else if (VALID_CURRENCIES.includes(sanitizedCurrency as Currency)) {
        currency = sanitizedCurrency as Currency;
      } else {
        errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
      }
    }
  }

  // notes (optional, max 300 chars)
  let notes: string | undefined;
  if (record.notes !== undefined && record.notes !== null) {
    if (typeof record.notes !== 'string') {
      errors.notes = 'Notes must be a string.';
    } else {
      const sanitizedNotes = sanitizeString(record.notes);
      if (sanitizedNotes.length > MAX_NOTES_LENGTH) {
        errors.notes = `Notes must not exceed ${MAX_NOTES_LENGTH} characters.`;
      } else if (sanitizedNotes.length > 0) {
        notes = sanitizedNotes;
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    return { valid: false, errors };
  }

  const data: EventInput = {
    eventType,
    date,
    budget: budget as number,
    guests: guests as number,
    currency,
    ...(notes !== undefined ? { notes } : {}),
  };

  return { valid: true, data };
}
