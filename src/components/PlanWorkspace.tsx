import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AgentRunResult, EventPlan } from '../types/planner';
import { FOCUS_RING, formatMoney } from '../utils/format';
import { computePlanMetrics, validatePlan } from '../validators/planValidator';
import { BudgetTab } from './workspace/BudgetTab';
import { ChecklistTab } from './workspace/ChecklistTab';
import { ExportActions } from './workspace/ExportActions';
import { ScheduleTab } from './workspace/ScheduleTab';

/** Props for the {@link PlanWorkspace} component. */
export interface PlanWorkspaceProps {
  result: AgentRunResult;
  running?: boolean;
  onToggleChecklist: (itemId: string, completed: boolean) => void;
  onUpdateBudgetCost?: (itemIndex: number, newCost: number) => void;
  onAskDevilsAdvocate?: (scenario: string) => void;
}

type TabId = 'schedule' | 'budget' | 'checklist';

const TABS: { id: TabId; label: string }[] = [
  { id: 'schedule', label: 'Schedule' },
  { id: 'budget', label: 'Budget Split' },
  { id: 'checklist', label: 'Checklist' },
];

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <dt className="text-xs font-medium text-slate-600">{label}</dt>
      <dd
        className={`mt-1 text-lg font-semibold ${
          tone === 'bad' ? 'text-red-800' : tone === 'good' ? 'text-teal-800' : 'text-slate-900'
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

/**
 * Interactive workspace presenting the verified event plan across Schedule, Budget Split,
 * and Checklist tabs with export actions and live budget re-auditing.
 */
export function PlanWorkspace({
  result,
  running = false,
  onToggleChecklist,
  onUpdateBudgetCost,
  onAskDevilsAdvocate,
}: PlanWorkspaceProps) {
  const [tab, setTab] = useState<TabId>('schedule');
  const [localEdit, setLocalEdit] = useState<{ plan: EventPlan; costs: Record<number, number> } | null>(null);
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    schedule: null,
    budget: null,
    checklist: null,
  });
  const { input, finalPlan } = result;
  const cur = input.currency;

  const effectivePlan = useMemo(() => {
    if (!onUpdateBudgetCost && localEdit && localEdit.plan === finalPlan) {
      return {
        ...finalPlan,
        budgetSplit: finalPlan.budgetSplit.map((b, idx) =>
          idx in localEdit.costs ? { ...b, estimatedCost: localEdit.costs[idx] } : b
        ),
      };
    }
    return finalPlan;
  }, [finalPlan, localEdit, onUpdateBudgetCost]);

  const metrics = useMemo(() => computePlanMetrics(effectivePlan, input), [effectivePlan, input]);
  const liveIssues = useMemo(() => validatePlan(effectivePlan, input), [effectivePlan, input]);
  const effectiveResult = useMemo(
    () => ({ ...result, finalPlan: effectivePlan, deterministicIssuesFinal: liveIssues }),
    [result, effectivePlan, liveIssues]
  );

  const util = Math.max(0, Math.min(100, Math.round(metrics.utilizationPercent)));
  const over = metrics.remainingBudget < 0;

  const handleCostChange = (itemIndex: number, nextCost: number) => {
    if (onUpdateBudgetCost) {
      onUpdateBudgetCost(itemIndex, nextCost);
      return;
    }
    setLocalEdit((prev) => ({
      plan: finalPlan,
      costs: { ...(prev && prev.plan === finalPlan ? prev.costs : {}), [itemIndex]: nextCost },
    }));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const idx = TABS.findIndex((t) => t.id === tab);
    let next: number;
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    else return;
    e.preventDefault();
    const id = TABS[next].id;
    setTab(id);
    tabRefs.current[id]?.focus();
  };

  return (
    <section aria-labelledby="plan-heading" className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="plan-heading" className="text-lg font-semibold text-slate-900">
            Verified plan: {input.eventType}
          </h2>
          <p className="text-sm text-slate-600">{input.date} · {input.guests} guests</p>
        </div>
        <ExportActions effectiveResult={effectiveResult} />
      </div>

      <p className="mt-3 text-sm text-slate-800">{finalPlan.summary}</p>

      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Allocated / Budget" value={`${formatMoney(metrics.totalAllocated, cur)} / ${formatMoney(input.budget, cur)}`} />
        <Kpi label={over ? 'Over budget by' : 'Remaining budget'} value={formatMoney(Math.abs(metrics.remainingBudget), cur)} tone={over ? 'bad' : 'good'} />
        <Kpi label="Cost per guest" value={formatMoney(metrics.costPerGuest, cur)} />
        <Kpi label="Utilization" value={`${Math.round(metrics.utilizationPercent)}%`} />
      </dl>
      <div
        className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-label="Budget utilization"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={util}
        aria-valuetext={`${Math.round(metrics.utilizationPercent)}% of budget allocated`}
      >
        <div className={`h-full ${over ? 'bg-red-700' : 'bg-teal-600'}`} style={{ width: `${util}%` }} />
      </div>

      <div role="tablist" aria-label="Plan workspace" className="mt-6 flex gap-1 border-b border-slate-200 print:hidden">
        {TABS.map((t) => {
          const selected = t.id === tab;
          return (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[t.id] = el; }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={onKeyDown}
              className={`-mb-px rounded-t-md border-b-2 px-4 py-2 text-sm font-medium ${FOCUS_RING} ${
                selected ? 'border-teal-700 text-teal-800' : 'border-transparent text-slate-700 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      <ScheduleTab schedule={effectivePlan.schedule} active={tab === 'schedule'} />
      <BudgetTab
        finalPlan={finalPlan}
        effectivePlan={effectivePlan}
        input={input}
        metrics={metrics}
        liveIssues={liveIssues}
        active={tab === 'budget'}
        running={running}
        onCostChange={handleCostChange}
        onAskDevilsAdvocate={onAskDevilsAdvocate}
      />
      <ChecklistTab
        checklist={effectivePlan.checklist}
        active={tab === 'checklist'}
        onToggleChecklist={onToggleChecklist}
      />
    </section>
  );
}
