import type { SavedRun } from '../utils/storage';
import { FOCUS_RING, formatMoney } from '../utils/format';

/** Props for the {@link Header} component. */
export interface HeaderProps {
  savedCount: number;
  historyOpen: boolean;
  onToggleHistory: () => void;
}

/** TrioPlan three-circle brand icon. */
export function TrioIcon({ className = 'h-9 w-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true" focusable="false">
      <g fill="none" stroke="#0F766E" strokeWidth="2">
        <circle cx="15" cy="15" r="9" />
        <circle cx="25" cy="15" r="9" />
        <circle cx="20" cy="24" r="9" />
      </g>
      <circle cx="15" cy="15" r="3.5" fill="#0F766E" />
      <circle cx="25" cy="15" r="3.5" fill="#14B8A6" />
      <circle cx="20" cy="24" r="3.5" fill="#0F766E" />
    </svg>
  );
}

/** Top application banner with brand identity and Saved Plans toggle. */
export function Header({ savedCount, historyOpen, onToggleHistory }: HeaderProps) {
  return (
    <header className="border-b border-slate-200 bg-white print:hidden">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="flex items-center gap-3">
          <TrioIcon />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">TrioPlan</h1>
            <p className="text-sm text-slate-600">Mastermind · Workhorse · Devil&apos;s Advocate</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleHistory}
          aria-expanded={historyOpen}
          aria-controls="saved-plans-panel"
          className={`rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:border-teal-700 hover:bg-slate-50 ${FOCUS_RING}`}
        >
          Saved Plans ({savedCount})
        </button>
      </div>
    </header>
  );
}

/** Props for the {@link SavedPlansPanel} component. */
export interface SavedPlansPanelProps {
  runs: SavedRun[];
  activeId: string | null;
  running: boolean;
  onLoad: (run: SavedRun) => void;
  onDelete: (id: string) => void;
}

/** Collapsible drawer listing locally persisted event plans. */
export function SavedPlansPanel({ runs, activeId, running, onLoad, onDelete }: SavedPlansPanelProps) {
  return (
    <section
      id="saved-plans-panel"
      aria-labelledby="saved-plans-heading"
      className="border-b border-slate-200 bg-slate-50 print:hidden"
    >
      <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <h2 id="saved-plans-heading" className="text-base font-semibold text-slate-900">
          Saved plans
        </h2>
        {runs.length === 0 ? (
          <p className="mt-2 text-sm text-slate-600">
            No saved plans yet. Generated plans are stored in this browser (latest 10).
          </p>
        ) : (
          <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {runs.map((run) => {
              const isActive = run.id === activeId;
              return (
                <li
                  key={run.id}
                  className={`rounded-lg border bg-white p-4 ${
                    isActive ? 'border-teal-700' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-slate-900">{run.result.input.eventType}</p>
                    {isActive && (
                      <span className="shrink-0 rounded-full border border-teal-700 bg-teal-50 px-2 py-0.5 text-xs font-semibold text-teal-900">
                        Active
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {run.result.input.date} · {run.result.input.guests} guests ·{' '}
                    {formatMoney(run.result.input.budget, run.result.input.currency)}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-600">
                    Saved {new Date(run.savedAt).toLocaleString()}
                  </p>
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      disabled={running}
                      onClick={() => onLoad(run)}
                      aria-label={`Open saved plan ${run.result.input.eventType}`}
                      className={`rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS_RING}`}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      onClick={() => onDelete(run.id)}
                      aria-label={`Delete saved plan ${run.result.input.eventType}`}
                      className={`rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 ${FOCUS_RING}`}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
