import {
  DEFAULT_CURRENCY,
  MAX_BUDGET,
  MAX_EVENT_TYPE_LENGTH,
  MAX_GUESTS,
  MAX_NOTES_LENGTH,
  MIN_BUDGET,
  MIN_EVENT_TYPE_LENGTH,
  MIN_GUESTS,
  VALID_CURRENCIES,
} from '../constants/config';
import type { Currency, EventInput } from '../types/planner';

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Result of validating and sanitizing a raw event brief object. */
export type InputValidationResult =
  | { valid: true; data: EventInput }
  | { valid: false; errors: Record<string, string> };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCurrency(value: string): value is Currency {
  return (VALID_CURRENCIES as readonly string[]).includes(value);
}

/**
 * Strips HTML angle brackets and trims surrounding whitespace to prevent XSS payloads.
 *
 * @param value Raw user-supplied string.
 * @returns Sanitized and trimmed string.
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
 *
 * @param raw Untrusted input payload.
 * @returns Discriminated validation result containing sanitized EventInput or field errors.
 */
export function validateEventInput(raw: unknown): InputValidationResult {
  if (!isRecord(raw)) {
    return {
      valid: false,
      errors: { _form: 'Input must be a JSON object.' },
    };
  }

  const errors: Record<string, string> = {};

  // eventType
  let eventType = '';
  if (typeof raw.eventType !== 'string') {
    errors.eventType = 'Event type is required and must be a string.';
  } else {
    eventType = sanitizeString(raw.eventType);
    if (eventType.length < MIN_EVENT_TYPE_LENGTH || eventType.length > MAX_EVENT_TYPE_LENGTH) {
      errors.eventType = `Event type must be between ${MIN_EVENT_TYPE_LENGTH} and ${MAX_EVENT_TYPE_LENGTH} characters.`;
    }
  }

  // date
  let date = '';
  if (typeof raw.date !== 'string') {
    errors.date = 'Date is required in YYYY-MM-DD format.';
  } else {
    date = sanitizeString(raw.date);
    if (!isValidCalendarDate(date)) {
      errors.date = 'Date must be a valid calendar date in YYYY-MM-DD format.';
    }
  }

  // budget
  const budget = raw.budget;
  if (
    typeof budget !== 'number' ||
    !Number.isFinite(budget) ||
    budget < MIN_BUDGET ||
    budget > MAX_BUDGET
  ) {
    errors.budget = `Budget must be a finite number between ${MIN_BUDGET} and ${MAX_BUDGET}.`;
  }

  // guests
  const guests = raw.guests;
  if (
    typeof guests !== 'number' ||
    !Number.isInteger(guests) ||
    guests < MIN_GUESTS ||
    guests > MAX_GUESTS
  ) {
    errors.guests = `Guests must be an integer between ${MIN_GUESTS} and ${MAX_GUESTS}.`;
  }

  // currency (defaults to 'INR' if omitted or empty)
  let currency: Currency = DEFAULT_CURRENCY;
  if (raw.currency !== undefined && raw.currency !== null && raw.currency !== '') {
    if (typeof raw.currency !== 'string') {
      errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
    } else {
      const sanitizedCurrency = sanitizeString(raw.currency);
      if (sanitizedCurrency === '') {
        currency = DEFAULT_CURRENCY;
      } else if (isCurrency(sanitizedCurrency)) {
        currency = sanitizedCurrency;
      } else {
        errors.currency = `Currency must be one of ${VALID_CURRENCIES.join(', ')}.`;
      }
    }
  }

  // notes (optional, max 300 chars)
  let notes: string | undefined;
  if (raw.notes !== undefined && raw.notes !== null) {
    if (typeof raw.notes !== 'string') {
      errors.notes = 'Notes must be a string.';
    } else {
      const sanitizedNotes = sanitizeString(raw.notes);
      if (sanitizedNotes.length > MAX_NOTES_LENGTH) {
        errors.notes = `Notes must not exceed ${MAX_NOTES_LENGTH} characters.`;
      } else if (sanitizedNotes.length > 0) {
        notes = sanitizedNotes;
      }
    }
  }

  if (Object.keys(errors).length > 0 || typeof budget !== 'number' || typeof guests !== 'number') {
    return { valid: false, errors };
  }

  const data: EventInput = {
    eventType,
    date,
    budget,
    guests,
    currency,
    ...(notes !== undefined ? { notes } : {}),
  };

  return { valid: true, data };
}
