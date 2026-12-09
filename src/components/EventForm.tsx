import { useState, type FormEvent } from 'react';
import {
  DEFAULT_CURRENCY,
  MAX_NOTES_LENGTH,
  MIN_BUDGET,
  MIN_GUESTS,
  NOTES_TEXTAREA_MAX_LENGTH,
  VALID_CURRENCIES,
} from '../constants/config';
import type { Currency, EventInput } from '../types/planner';
import { validateEventInput } from '../validators/inputValidator';
import { FOCUS_RING } from '../utils/format';

/** Props for the {@link EventForm} component. */
export interface EventFormProps {
  running: boolean;
  onSubmit: (input: EventInput) => void;
}

interface FormState {
  eventType: string;
  date: string;
  budget: string;
  currency: Currency;
  guests: string;
  notes: string;
}

function isCurrency(value: string): value is Currency {
  return (VALID_CURRENCIES as readonly string[]).includes(value);
}

function daysFromNow(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const PRESETS: { label: string; build: () => FormState }[] = [
  {
    label: 'College Tech Fest',
    build: () => ({
      eventType: 'College Tech Fest',
      date: daysFromNow(45),
      budget: '500000',
      currency: 'INR',
      guests: '400',
      notes: 'Main auditorium plus 3 workshop rooms. Chief guest keynote at the opening. Vegetarian lunch.',
    }),
  },
  {
    label: 'AI Hands-on Workshop',
    build: () => ({
      eventType: 'AI Hands-on Workshop',
      date: daysFromNow(21),
      budget: '150000',
      currency: 'INR',
      guests: '60',
      notes: 'Full-day lab with laptops, reliable Wi-Fi, and a working lunch. Beginner friendly.',
    }),
  },
  {
    label: '25th Birthday Dinner',
    build: () => ({
      eventType: '25th Birthday Dinner',
      date: daysFromNow(30),
      budget: '80000',
      currency: 'INR',
      guests: '25',
      notes: 'Rooftop evening dinner, warm lighting theme. Two vegan guests, one nut allergy.',
    }),
  },
];

const INITIAL: FormState = {
  eventType: '',
  date: '',
  budget: '',
  currency: DEFAULT_CURRENCY,
  guests: '',
  notes: '',
};

const inputClass = (invalid: boolean) =>
  `mt-1 block w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 ${
    invalid ? 'border-red-700' : 'border-slate-300'
  } ${FOCUS_RING}`;

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <p
      id={id}
      className={message ? 'mt-1 text-sm text-red-700' : ''}
      role={message ? 'alert' : undefined}
    >
      {message ?? ''}
    </p>
  );
}

/**
 * Event brief intake form with quick-fill demo presets and accessible client-side validation.
 */
export function EventForm({ running, onSubmit }: EventFormProps) {
  const [form, setForm] = useState<FormState>(INITIAL);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (running) return;
    const raw = {
      eventType: form.eventType,
      date: form.date,
      budget: form.budget.trim() === '' ? NaN : Number(form.budget),
      guests: form.guests.trim() === '' ? NaN : Number(form.guests),
      currency: form.currency,
      notes: form.notes,
    };
    const result = validateEventInput(raw);
    if (!result.valid) {
      setErrors(result.errors);
      const first = ['eventType', 'date', 'budget', 'currency', 'guests', 'notes'].find(
        (k) => result.errors[k]
      );
      if (first) document.getElementById(`field-${first}`)?.focus();
      return;
    }
    setErrors({});
    onSubmit(result.data);
  };

  const describe = (name: string) => `error-${name}`;

  return (
    <section aria-labelledby="form-heading" className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 id="form-heading" className="text-lg font-semibold text-slate-900">
        Event brief
      </h2>

      <div className="mt-3" role="group" aria-labelledby="presets-label">
        <p id="presets-label" className="text-sm text-slate-600">
          Quick-fill a demo brief
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={running}
              onClick={() => {
                setForm(p.build());
                setErrors({});
              }}
              className={`rounded-full border border-teal-700 bg-white px-3 py-1 text-sm font-medium text-teal-800 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
        <div>
          <label htmlFor="field-eventType" className="block text-sm font-medium text-slate-900">
            Event type
          </label>
          <input
            id="field-eventType"
            type="text"
            value={form.eventType}
            onChange={(e) => set('eventType', e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.eventType)}
            aria-describedby={describe('eventType')}
            placeholder="e.g. College Tech Fest"
            className={inputClass(Boolean(errors.eventType))}
          />
          <FieldError id={describe('eventType')} message={errors.eventType} />
        </div>

        <div>
          <label htmlFor="field-date" className="block text-sm font-medium text-slate-900">
            Date
          </label>
          <input
            id="field-date"
            type="date"
            value={form.date}
            onChange={(e) => set('date', e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.date)}
            aria-describedby={describe('date')}
            className={inputClass(Boolean(errors.date))}
          />
          <FieldError id={describe('date')} message={errors.date} />
        </div>

        <div className="grid grid-cols-3 gap-x-3">
          <div className="col-span-2">
            <label htmlFor="field-budget" className="block text-sm font-medium text-slate-900">
              Budget
            </label>
            <input
              id="field-budget"
              type="number"
              inputMode="decimal"
              min={MIN_BUDGET}
              value={form.budget}
              onChange={(e) => set('budget', e.target.value)}
              aria-required="true"
              aria-invalid={Boolean(errors.budget)}
              aria-describedby={describe('budget')}
              placeholder="500000"
              className={inputClass(Boolean(errors.budget))}
            />
          </div>
          <div>
            <label htmlFor="field-currency" className="block text-sm font-medium text-slate-900">
              Currency
            </label>
            <select
              id="field-currency"
              value={form.currency}
              onChange={(e) => {
                if (isCurrency(e.target.value)) {
                  set('currency', e.target.value);
                }
              }}
              aria-invalid={Boolean(errors.currency)}
              aria-describedby={describe('currency')}
              className={inputClass(Boolean(errors.currency))}
            >
              {VALID_CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="col-span-3">
            <FieldError id={describe('budget')} message={errors.budget} />
            <FieldError id={describe('currency')} message={errors.currency} />
          </div>
        </div>

        <div>
          <label htmlFor="field-guests" className="block text-sm font-medium text-slate-900">
            Number of guests
          </label>
          <input
            id="field-guests"
            type="number"
            inputMode="numeric"
            min={MIN_GUESTS}
            step={1}
            value={form.guests}
            onChange={(e) => set('guests', e.target.value)}
            aria-required="true"
            aria-invalid={Boolean(errors.guests)}
            aria-describedby={describe('guests')}
            placeholder="100"
            className={inputClass(Boolean(errors.guests))}
          />
          <FieldError id={describe('guests')} message={errors.guests} />
        </div>

        <div>
          <label htmlFor="field-notes" className="block text-sm font-medium text-slate-900">
            Notes <span className="font-normal text-slate-600">(optional)</span>
          </label>
          <textarea
            id="field-notes"
            rows={3}
            maxLength={NOTES_TEXTAREA_MAX_LENGTH}
            value={form.notes}
            onChange={(e) => set('notes', e.target.value)}
            aria-invalid={Boolean(errors.notes)}
            aria-describedby={`${describe('notes')} hint-notes`}
            placeholder="Venue, theme, dietary constraints…"
            className={inputClass(Boolean(errors.notes))}
          />
          <p
            id="hint-notes"
            className={`mt-1 text-xs ${form.notes.trim().length > MAX_NOTES_LENGTH ? 'text-red-700' : 'text-slate-600'}`}
          >
            {form.notes.trim().length}/{MAX_NOTES_LENGTH} characters.
          </p>
          <FieldError id={describe('notes')} message={errors.notes} />
        </div>

        <button
          type="submit"
          disabled={running}
          aria-busy={running}
          className={`w-full rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
        >
          {running ? 'Agents are working…' : 'Generate verified plan'}
        </button>
      </form>
    </section>
  );
}
