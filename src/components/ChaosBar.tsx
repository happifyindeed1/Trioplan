import { useState } from 'react';
import { CHAOS_INPUT_MAX_LENGTH, MIN_CHAOS_SCENARIO_LENGTH } from '../constants/config';
import { sanitizeString } from '../validators/inputValidator';
import { FOCUS_RING } from '../utils/format';

/** Optional quantitative multipliers applied to the event brief during Chaos Mode. */
export interface ChaosAdjustment {
  budgetFactor?: number;
  guestsFactor?: number;
}

/** Props for the {@link ChaosBar} component. */
export interface ChaosBarProps {
  disabled: boolean;
  onRun: (scenario: string, adjust?: ChaosAdjustment) => void;
}

const SCENARIOS: { label: string; scenario: string; adjust?: ChaosAdjustment }[] = [
  {
    label: 'Cut Budget by 20%',
    scenario: 'Sponsor withdrew: the total budget is cut by 20%. Re-balance the plan to fit the reduced budget.',
    adjust: { budgetFactor: 0.8 },
  },
  {
    label: '+30% Extra Guests',
    scenario: '30% more guests than planned have registered. Scale catering, seating and logistics accordingly.',
    adjust: { guestsFactor: 1.3 },
  },
  {
    label: 'Chief Guest Delayed 45m',
    scenario: 'The chief guest arrives 45 minutes late. Re-sequence the schedule without breaking later slots.',
  },
];

/**
 * Chaos Mode control panel allowing one-click or custom disruption stress-tests.
 */
export function ChaosBar({ disabled, onRun }: ChaosBarProps) {
  const [custom, setCustom] = useState('');
  const [error, setError] = useState('');

  const btn = `rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:border-teal-700 hover:bg-teal-50 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`;

  return (
    <section aria-labelledby="chaos-heading" className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 id="chaos-heading" className="text-lg font-semibold text-slate-900">
        Chaos Mode
      </h2>
      <p className="mt-1 text-sm text-slate-600">Stress-test the verified plan against a surprise.</p>

      <div className="mt-3 flex flex-wrap gap-2">
        {SCENARIOS.map((s) => (
          <button
            key={s.label}
            type="button"
            disabled={disabled}
            onClick={() => onRun(s.scenario, s.adjust)}
            className={btn}
          >
            {s.label}
          </button>
        ))}
      </div>

      <form
        className="mt-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (disabled) return;
          const clean = sanitizeString(custom);
          if (clean.length < MIN_CHAOS_SCENARIO_LENGTH) {
            setError(`Describe the scenario in at least ${MIN_CHAOS_SCENARIO_LENGTH} characters.`);
            document.getElementById('chaos-custom')?.focus();
            return;
          }
          setError('');
          onRun(clean);
          setCustom('');
        }}
      >
        <label htmlFor="chaos-custom" className="block text-sm font-medium text-slate-900">
          Custom scenario
        </label>
        <div className="mt-1 flex gap-2">
          <input
            id="chaos-custom"
            type="text"
            maxLength={CHAOS_INPUT_MAX_LENGTH}
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value);
              if (error) setError('');
            }}
            aria-invalid={Boolean(error)}
            aria-describedby="error-chaos-custom"
            placeholder="e.g. Heavy rain, outdoor stage unusable"
            className={`min-w-0 flex-1 rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-600 ${
              error ? 'border-red-700' : 'border-slate-300'
            } ${FOCUS_RING}`}
          />
          <button
            type="submit"
            disabled={disabled}
            className={`rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
          >
            Stress-Test
          </button>
        </div>
        <p
          id="error-chaos-custom"
          className={error ? 'mt-1 text-sm text-red-700' : ''}
          role={error ? 'alert' : undefined}
        >
          {error}
        </p>
      </form>
    </section>
  );
}
