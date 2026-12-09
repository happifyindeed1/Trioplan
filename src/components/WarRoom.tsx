import { useEffect, useRef, useState } from 'react';
import type { WarRoomLog } from '../types/planner';
import { FOCUS_RING } from '../utils/format';

/** Props for the {@link WarRoom} live pipeline status component. */
export interface WarRoomProps {
  logs: WarRoomLog[];
  running: boolean;
}

type StepState = 'pending' | 'active' | 'passed' | 'rejected' | 'revising' | 'failed';

const STEPS: { agent: WarRoomLog['agent']; label: string }[] = [
  { agent: 'Mastermind', label: '1. Mastermind' },
  { agent: 'Workhorse', label: '2. Workhorse' },
  { agent: 'Validator', label: '3. Math & Clash Validator' },
  { agent: 'DevilsAdvocate', label: "4. Devil's Advocate" },
];

const AGENT_LABEL: Record<WarRoomLog['agent'], string> = {
  Mastermind: 'Mastermind',
  Workhorse: 'Workhorse',
  Validator: 'Validator',
  DevilsAdvocate: "Devil's Advocate",
};

function stepState(logs: WarRoomLog[], agent: WarRoomLog['agent'], running: boolean): StepState {
  const mine = logs.filter((l) => l.agent === agent);
  const last = mine[mine.length - 1];
  if (!last) return 'pending';
  if (last.status === 'running') return running ? 'active' : 'failed';
  if (last.status === 'rejected') return running ? 'revising' : 'rejected';
  return 'passed';
}

const STATUS_STYLE: Record<WarRoomLog['status'], string> = {
  running: 'border-slate-300 bg-slate-50 text-slate-800',
  passed: 'border-teal-700 bg-teal-50 text-teal-900',
  fixed: 'border-teal-700 bg-teal-50 text-teal-900',
  rejected: 'border-red-700 bg-red-50 text-red-900',
};

function Spinner() {
  return (
    <svg className="h-4 w-4 animate-spin text-teal-700" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

function StepIcon({ state }: { state: StepState }) {
  if (state === 'active') return <Spinner />;
  if (state === 'passed')
    return (
      <svg className="h-4 w-4 text-teal-700" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M4 10.5l4 4 8-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  if (state === 'rejected' || state === 'revising' || state === 'failed')
    return (
      <svg className="h-4 w-4 text-red-700" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    );
  return <span className="h-2.5 w-2.5 rounded-full border-2 border-slate-400" aria-hidden="true" />;
}

const STATE_TEXT: Record<StepState, string> = {
  pending: 'Waiting',
  active: 'Working',
  passed: 'Passed',
  rejected: 'Rejected',
  revising: 'Rejected · revising',
  failed: 'Failed',
};

/**
 * Glass-box Agent War Room displaying live pipeline step states and a collapsible activity log.
 */
export function WarRoom({ logs, running }: WarRoomProps) {
  const [expanded, setExpanded] = useState(true);
  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const latestSummary = logs[logs.length - 1]?.summary;
  const statusAnnouncement = running
    ? latestSummary ?? 'Agents are running.'
    : logs.length > 0
      ? `Pipeline idle. ${latestSummary ?? ''}`.trim()
      : 'Agents idle. Ready to plan your event.';

  useEffect(() => {
    if (expanded && logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [logs.length, expanded]);

  return (
    <section
      aria-labelledby="warroom-heading"
      aria-busy={running}
      className="rounded-xl border border-slate-200 bg-white p-5 print:hidden"
    >
      <p role="status" aria-live="polite" aria-busy={running} className="sr-only">
        {statusAnnouncement}
      </p>
      <div className="flex items-center justify-between gap-3">
        <h2 id="warroom-heading" className="text-lg font-semibold text-slate-900">
          Agent War Room
        </h2>
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-controls="warroom-log"
          className={`rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 ${FOCUS_RING}`}
        >
          {expanded ? 'Collapse log' : 'Expand log'}
        </button>
      </div>

      <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Agent pipeline progress">
        {STEPS.map((s) => {
          const state = stepState(logs, s.agent, running);
          const bad = state === 'rejected' || state === 'revising' || state === 'failed';
          return (
            <li
              key={s.agent}
              aria-current={state === 'active' ? 'step' : undefined}
              className={`rounded-lg border p-3 ${
                state === 'active'
                  ? 'border-teal-700 bg-teal-50'
                  : bad
                    ? 'border-red-700 bg-red-50'
                    : state === 'passed'
                      ? 'border-teal-700 bg-white'
                      : 'border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-2">
                <StepIcon state={state} />
                <span className="text-sm font-semibold text-slate-900">{s.label}</span>
              </div>
              <p className={`mt-1 text-xs font-medium ${bad ? 'text-red-900' : 'text-slate-700'}`}>
                {STATE_TEXT[state]}
              </p>
            </li>
          );
        })}
      </ol>

      <div
        ref={logBoxRef}
        id="warroom-log"
        role="log"
        aria-live="polite"
        aria-busy={running}
        aria-label="Agent activity log"
        hidden={!expanded}
        className="mt-4 max-h-80 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3"
      >
        {logs.length === 0 ? (
          <p className="text-sm text-slate-600">
            {running ? 'Agents are warming up…' : 'Agent activity will stream here once you generate a plan.'}
          </p>
        ) : (
          <ul className="space-y-2">
            {logs.map((log, idx) => (
              <li key={`${log.id}-${idx}`} className="rounded-md border border-slate-200 bg-white p-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 text-xs font-semibold text-white">
                    {AGENT_LABEL[log.agent]}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[log.status]}`}>
                    {log.status}
                  </span>
                  <span className="text-xs text-slate-600">{log.stage}</span>
                  <time className="ml-auto text-xs text-slate-600" dateTime={log.timestamp}>
                    {new Date(log.timestamp).toLocaleTimeString()}
                  </time>
                </div>
                <p className="mt-1.5 text-slate-800">{log.summary}</p>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
