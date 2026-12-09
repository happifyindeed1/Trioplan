import { describe, expect, it } from 'vitest';
import { sanitizeString, validateEventInput } from '../validators/inputValidator';

describe('inputValidator', () => {
  it('accepts valid complete input', () => {
    const result = validateEventInput({
      eventType: '  Annual Tech Summit  ',
      date: '2026-11-14',
      budget: 250000,
      guests: 180,
      currency: 'USD',
      notes: 'Include livestream and vegan lunch options',
    });

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.data).toEqual({
        eventType: 'Annual Tech Summit',
        date: '2026-11-14',
        budget: 250000,
        guests: 180,
        currency: 'USD',
        notes: 'Include livestream and vegan lunch options',
      });
    }
  });

  it('defaults currency to INR when omitted or empty', () => {
    const result = validateEventInput({
      eventType: 'Startup Demo Day',
      date: '2026-08-20',
      budget: 100000,
      guests: 80,
    });

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.data.currency).toBe('INR');
      expect(result.data.notes).toBeUndefined();
    }
  });

  it('strips HTML angle brackets < and > from strings to prevent XSS payloads', () => {
    expect(sanitizeString('  <script>alert("x")</script>  ')).toBe('scriptalert("x")/script');

    const result = validateEventInput({
      eventType: '<b>Tech Gala</b>',
      date: '2026-12-01',
      budget: 5000,
      guests: 50,
      currency: 'EUR',
      notes: '<img src=x onerror=alert(1)>Outdoor patio',
    });

    expect(result.valid).toBe(true);
    if (result.valid) {
      expect(result.data.eventType).not.toContain('<');
      expect(result.data.eventType).not.toContain('>');
      expect(result.data.notes).not.toContain('<');
      expect(result.data.notes).not.toContain('>');
      expect(result.data.eventType).toBe('bTech Gala/b');
    }
  });

  it('rejects negative, tiny, huge, or NaN budgets', () => {
    for (const badBudget of [-500, 0, 99, 100_000_001, Number.NaN, Number.POSITIVE_INFINITY]) {
      const result = validateEventInput({
        eventType: 'Product Launch',
        date: '2026-09-10',
        budget: badBudget,
        guests: 40,
        currency: 'USD',
      });
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.budget).toBeDefined();
      }
    }
  });

  it('rejects 0, negative, fractional, or oversized guest counts', () => {
    for (const badGuests of [0, -10, 12.5, 50_001]) {
      const result = validateEventInput({
        eventType: 'Product Launch',
        date: '2026-09-10',
        budget: 5000,
        guests: badGuests,
        currency: 'USD',
      });
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.guests).toBeDefined();
      }
    }
  });

  it('rejects impossible calendar dates like 2026-02-30 and non-leap 2026-02-29, while allowing 2024-02-29', () => {
    for (const badDate of ['2026-02-30', '2026-02-29', '2026-13-01', '26-05-01', 'not-a-date']) {
      const result = validateEventInput({
        eventType: 'Workshop',
        date: badDate,
        budget: 2000,
        guests: 25,
        currency: 'GBP',
      });
      expect(result.valid).toBe(false);
      if (!result.valid) {
        expect(result.errors.date).toBeDefined();
      }
    }

    const leapResult = validateEventInput({
      eventType: 'Leap Day Conference',
      date: '2024-02-29',
      budget: 2000,
      guests: 25,
      currency: 'GBP',
    });
    expect(leapResult.valid).toBe(true);
  });

  it('rejects too-short/oversized eventType and oversized notes', () => {
    const result = validateEventInput({
      eventType: 'AB',
      date: '2026-10-15',
      budget: 1000,
      guests: 10,
      currency: 'INR',
      notes: 'x'.repeat(301),
    });
    expect(result.valid).toBe(false);
    if (!result.valid) {
      expect(result.errors.eventType).toBeDefined();
      expect(result.errors.notes).toBeDefined();
    }

    const tooLongType = validateEventInput({
      eventType: 'a'.repeat(121),
      date: '2026-10-15',
      budget: 1000,
      guests: 10,
    });
    expect(tooLongType.valid).toBe(false);
    if (!tooLongType.valid) {
      expect(tooLongType.errors.eventType).toBeDefined();
    }
  });

  it('rejects invalid currency and non-object inputs', () => {
    const badCurrency = validateEventInput({
      eventType: 'Team Offsite',
      date: '2026-10-15',
      budget: 5000,
      guests: 20,
      currency: 'JPY',
    });
    expect(badCurrency.valid).toBe(false);
    if (!badCurrency.valid) {
      expect(badCurrency.errors.currency).toBeDefined();
    }

    for (const badRoot of [null, 'string', 42, ['array']]) {
      const res = validateEventInput(badRoot);
      expect(res.valid).toBe(false);
      if (!res.valid) {
        expect(res.errors._form).toBeDefined();
      }
    }
  });
});
