import { useState } from 'react';
import { MAX_VISIBLE_CHANGES_DEFAULT, RISK_SCORE_GOOD_THRESHOLD } from '../constants/config';
import type {
  AgentRunResult,
  BudgetItem,
  ChecklistItem,
  EventPlan,
  ScheduleItem,
} from '../types/planner';
import { FOCUS_RING, formatMoney } from '../utils/format';

/** Props for the {@link AuditDiffPanel} component. */
export interface AuditDiffPanelProps {
  result: AgentRunResult;
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <dt className="text-xs font-medium text-slate-600">{label}</dt>
      <dd
        className={`mt-1 text-xl font-semibold ${
          tone === 'bad' ? 'text-red-800' : tone === 'good' ? 'text-teal-800' : 'text-slate-900'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function scheduleEqual(a: ScheduleItem, b: ScheduleItem): boolean {
  return (
    a.startTime === b.startTime &&
    a.endTime === b.endTime &&
    a.title === b.title &&
    a.owner === b.owner &&
    a.location === b.location &&
    a.notes === b.notes
  );
}

function budgetEqual(a: BudgetItem, b: BudgetItem): boolean {
  return (
    a.category === b.category &&
    a.item === b.item &&
    a.estimatedCost === b.estimatedCost &&
    a.priority === b.priority &&
    a.rationale === b.rationale
  );
}

function checklistEqual(a: ChecklistItem, b: ChecklistItem): boolean {
  return (
    a.task === b.task &&
    a.phase === b.phase &&
    a.owner === b.owner &&
    a.dueOffset === b.dueOffset
  );
}

function hasMatchingItem<T extends { id: string }>(
  item: T,
  others: T[],
  equalFn: (a: T, b: T) => boolean
): boolean {
  const match = others.find((o) => o.id === item.id);
  if (match && equalFn(item, match)) return true;
  return others.some((o) => equalFn(item, o));
}

function PlanColumn({
  title,
  variant,
  riskScore,
  plan,
  other,
  currency,
}: {
  title: string;
  variant: 'before' | 'after';
  riskScore: number;
  plan: EventPlan;
  other: EventPlan;
  currency: AgentRunResult['input']['currency'];
}) {
  const total = plan.budgetSplit.reduce(
    (s, b) => (Number.isFinite(b.estimatedCost) && b.estimatedCost > 0 ? s + b.estimatedCost : s),
    0
  );
  const diffHighlight =
    variant === 'after'
      ? 'bg-teal-50 text-slate-900 ring-1 ring-teal-600'
      : 'bg-slate-100 text-slate-900 ring-1 ring-slate-400';
  const diffLabel = variant === 'after' ? 'Updated:' : 'Changed:';

  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        <span className="text-xs font-medium text-slate-600">Risk {riskScore}/100</span>
      </div>
      <p className="mt-1 text-sm text-slate-700">
        Total allocated: <strong>{formatMoney(total, currency)}</strong> · {plan.schedule.length} schedule ·{' '}
        {plan.budgetSplit.length} budget · {plan.checklist.length} checklist
      </p>

      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">Schedule</h4>
      <ul className="mt-1 space-y-1.5 text-sm">
        {plan.schedule.map((s, idx) => {
          const same = hasMatchingItem(s, other.schedule, scheduleEqual);
          return (
            <li key={`${s.id}-${idx}`} className={`rounded px-2 py-1 ${same ? 'text-slate-800' : diffHighlight}`}>
              {!same && <span className="mr-1 font-semibold">{diffLabel}</span>}
              <span className="font-medium">
                {s.startTime}–{s.endTime} {s.title}
              </span>
              <span className="block text-xs text-slate-600">
                {s.owner} · {s.location}
                {s.notes ? ` — ${s.notes}` : ''}
              </span>
            </li>
          );
        })}
      </ul>

      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">Budget</h4>
      <ul className="mt-1 space-y-1.5 text-sm">
        {plan.budgetSplit.map((b, idx) => {
          const same = hasMatchingItem(b, other.budgetSplit, budgetEqual);
          return (
            <li key={`${b.id}-${idx}`} className={`rounded px-2 py-1 ${same ? 'text-slate-800' : diffHighlight}`}>
              {!same && <span className="mr-1 font-semibold">{diffLabel}</span>}
              <span className="font-medium">
                {b.item} · {formatMoney(b.estimatedCost, currency)}
              </span>
              <span className="block text-xs text-slate-600">
                {b.category} · {b.priority}
              </span>
            </li>
          );
        })}
      </ul>

      <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-slate-600">Checklist</h4>
      <ul className="mt-1 space-y-1.5 text-sm">
        {plan.checklist.map((c, idx) => {
          const same = hasMatchingItem(c, other.checklist, checklistEqual);
          return (
            <li key={`${c.id}-${idx}`} className={`rounded px-2 py-1 ${same ? 'text-slate-800' : diffHighlight}`}>
              {!same && <span className="mr-1 font-semibold">{diffLabel}</span>}
              <span>{c.task}</span>
              <span className="block text-xs text-slate-600">
                {c.phase} · {c.owner} · {c.dueOffset}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * Displays Devil's Advocate audit metrics, Draft 1 flaws caught, itemized changes, and side-by-side plan diff.
 */
export function AuditDiffPanel({ result }: AuditDiffPanelProps) {
  const [compare, setCompare] = useState(false);
  const [flawsOpen, setFlawsOpen] = useState(false);
  const [showAllChanges, setShowAllChanges] = useState(false);
  const { audit1, finalAudit, deterministicIssuesDraft1, deterministicIssuesFinal } = result;

  const totalChanges = result.changesMade.length;
  const hasMoreChanges = totalChanges > MAX_VISIBLE_CHANGES_DEFAULT;
  const visibleChanges =
    showAllChanges || !hasMoreChanges
      ? result.changesMade
      : result.changesMade.slice(-MAX_VISIBLE_CHANGES_DEFAULT);

  const draftCount = deterministicIssuesDraft1.length + audit1.issuesFound.length;
  const remaining = deterministicIssuesFinal.length + finalAudit.issuesFound.length;
  const currency = result.input.currency;

  const activeToggle = `rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800 ${FOCUS_RING}`;
  const inactiveToggle = `rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-900 hover:border-teal-700 hover:bg-teal-50 ${FOCUS_RING}`;

  return (
    <section aria-labelledby="audit-heading" className="rounded-xl border border-slate-200 bg-white p-5 print:hidden">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="audit-heading" className="text-lg font-semibold text-slate-900">
          Caught by Devil&apos;s Advocate
        </h2>
        <span
          className={`rounded-full border px-3 py-1 text-sm font-semibold ${
            finalAudit.approved ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-red-700 bg-red-50 text-red-900'
          }`}
        >
          {finalAudit.approved ? '✓ Approved' : '✕ Not approved'}
        </span>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Risk score"
          value={`${finalAudit.riskScore}/100`}
          tone={finalAudit.riskScore <= RISK_SCORE_GOOD_THRESHOLD ? 'good' : 'bad'}
        />
        <Stat label="Revisions used" value={String(result.revisionsUsed)} />
        <Stat label="Issues in Draft 1" value={String(draftCount)} tone={draftCount > 0 ? 'bad' : 'good'} />
        <Stat label="Remaining in final" value={String(remaining)} tone={remaining === 0 ? 'good' : 'bad'} />
      </dl>
      <p className="mt-3 text-sm text-slate-700">{finalAudit.verdict}</p>

      <h3 className="mt-5 text-sm font-semibold text-slate-900">Changes made</h3>
      {totalChanges === 0 ? (
        <p className="mt-1 text-sm text-slate-600">No changes were required.</p>
      ) : (
        <>
          <ul id="changes-made-list" className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-800">
            {visibleChanges.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
          {hasMoreChanges && (
            <button
              type="button"
              onClick={() => setShowAllChanges((v) => !v)}
              aria-expanded={showAllChanges}
              aria-controls="changes-made-list"
              className={`mt-2 rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 ${FOCUS_RING}`}
            >
              {showAllChanges ? 'Show fewer' : `Show all ${totalChanges} changes`}
            </button>
          )}
        </>
      )}

      <div className="mt-4">
        <button
          type="button"
          onClick={() => setFlawsOpen((v) => !v)}
          aria-expanded={flawsOpen}
          aria-controls="draft-flaws"
          className={`rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-slate-50 ${FOCUS_RING}`}
        >
          {flawsOpen ? 'Hide' : 'Show'} Draft 1 flaws caught ({draftCount})
        </button>
        <div id="draft-flaws" hidden={!flawsOpen} className="mt-3">
          {draftCount === 0 ? (
            <p className="text-sm text-slate-600">Draft 1 had no flagged issues.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {deterministicIssuesDraft1.map((i, idx) => (
                <li key={`${i.id}-${idx}`} className="rounded-md border border-slate-200 p-2.5">
                  <span className="mr-2 rounded bg-slate-900 px-1.5 py-0.5 text-xs font-semibold text-white">
                    Validator · {i.severity}
                  </span>
                  <span className="text-slate-900">{i.message}</span>
                  <p className="mt-1 text-slate-700">Fix: {i.fixHint}</p>
                </li>
              ))}
              {audit1.issuesFound.map((i, idx) => (
                <li key={`da-${idx}`} className="rounded-md border border-slate-200 p-2.5">
                  <span className="mr-2 rounded bg-red-800 px-1.5 py-0.5 text-xs font-semibold text-white">
                    Devil&apos;s Advocate · {i.severity}
                  </span>
                  <span className="text-slate-900">{i.issue}</span>
                  <p className="mt-1 text-slate-700">Required fix: {i.requiredFix}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-slate-200 pt-4">
        <div role="group" aria-label="Plan comparison view" className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setCompare(false)}
            aria-pressed={!compare}
            className={!compare ? activeToggle : inactiveToggle}
          >
            View Final Verified Plan
          </button>
          <button
            type="button"
            onClick={() => setCompare(true)}
            aria-pressed={compare}
            className={compare ? activeToggle : inactiveToggle}
          >
            Compare with Draft 1
          </button>
        </div>
        {compare && (
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <PlanColumn
              title="Draft 1 (before)"
              variant="before"
              riskScore={audit1.riskScore}
              plan={result.draft1}
              other={result.finalPlan}
              currency={currency}
            />
            <PlanColumn
              title="Final verified plan (after)"
              variant="after"
              riskScore={finalAudit.riskScore}
              plan={result.finalPlan}
              other={result.draft1}
              currency={currency}
            />
          </div>
        )}
      </div>
    </section>
  );
}
