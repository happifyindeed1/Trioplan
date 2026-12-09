import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AgentRunResult, ChecklistItem, EventPlan } from '../types/planner';
import { computePlanMetrics, parseTimeToMinutes, validatePlan } from '../validators/planValidator';
import { generateIcsContent } from '../utils/exportIcs';
import { downloadTextFile, exportFileName, planToJson, planToMarkdown } from '../utils/exportPlan';
import { FOCUS_RING, formatMoney, formatMoneyPlain } from '../utils/format';

interface PlanWorkspaceProps {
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

const PHASES: { key: ChecklistItem['phase']; label: string }[] = [
  { key: 'pre-event', label: 'Pre-event' },
  { key: 'day-of', label: 'Day-of' },
  { key: 'post-event', label: 'Post-event' },
];

const CATEGORY_COLORS = [
  'bg-teal-800',
  'bg-teal-600',
  'bg-teal-400',
  'bg-cyan-700',
  'bg-slate-700',
  'bg-slate-500',
  'bg-emerald-700',
  'bg-slate-400',
] as const;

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

export function PlanWorkspace({
  result,
  running = false,
  onToggleChecklist,
  onUpdateBudgetCost,
  onAskDevilsAdvocate,
}: PlanWorkspaceProps) {
  const [tab, setTab] = useState<TabId>('schedule');
  const [localEdit, setLocalEdit] = useState<{ plan: EventPlan; costs: Record<number, number> } | null>(null);
  const [editingCell, setEditingCell] = useState<{ plan: EventPlan; rowKey: string; raw: string } | null>(null);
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
    () => ({
      ...result,
      finalPlan: effectivePlan,
      deterministicIssuesFinal: liveIssues,
    }),
    [result, effectivePlan, liveIssues]
  );

  const budgetOverflowIssue = liveIssues.find((i) => i.id === 'budget_overflow');
  const invalidCostIssue = liveIssues.find((i) => i.id === 'invalid_cost');

  const categoryBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const row of effectivePlan.budgetSplit) {
      if (typeof row.estimatedCost !== 'number' || !Number.isFinite(row.estimatedCost) || row.estimatedCost <= 0) {
        continue;
      }
      const category = row.category.trim() || 'Uncategorized';
      totals.set(category, (totals.get(category) ?? 0) + row.estimatedCost);
    }
    const entries = [...totals.entries()].sort((a, b) => b[1] - a[1]);
    const totalPositive = entries.reduce((sum, [, amount]) => sum + amount, 0);
    return entries.map(([category, amount], idx) => ({
      category,
      amount,
      sharePercent: totalPositive > 0 ? Math.round((amount / totalPositive) * 1000) / 10 : 0,
      colorClass: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
    }));
  }, [effectivePlan.budgetSplit]);

  const breakdownAriaLabel =
    categoryBreakdown.length === 0
      ? 'Category breakdown: no positive costs allocated'
      : `Category breakdown: ${categoryBreakdown
          .map((c) => `${c.category} ${Math.round(c.sharePercent)}%`)
          .join(', ')}`;

  const util = Math.max(0, Math.min(100, Math.round(metrics.utilizationPercent)));
  const over = metrics.remainingBudget < 0;

  const sortedSchedule = useMemo(
    () =>
      effectivePlan.schedule
        .map((item, idx) => ({
          item,
          idx,
          startMin: parseTimeToMinutes(item.startTime),
          endMin: parseTimeToMinutes(item.endTime),
        }))
        .sort((a, b) => {
          if (a.startMin !== null && b.startMin !== null) {
            return a.startMin - b.startMin || (a.endMin ?? 0) - (b.endMin ?? 0) || a.idx - b.idx;
          }
          if (a.startMin !== null) return -1;
          if (b.startMin !== null) return 1;
          return a.idx - b.idx;
        })
        .map((entry) => entry.item),
    [effectivePlan.schedule]
  );

  const checklistGroups = useMemo(() => {
    const knownPhases = new Set<string>(PHASES.map((p) => p.key));
    const groups: { key: string; label: string; items: ChecklistItem[] }[] = [];
    for (const phase of PHASES) {
      const items = effectivePlan.checklist.filter((c) => c.phase === phase.key);
      if (items.length > 0) groups.push({ key: phase.key, label: phase.label, items });
    }
    const otherItems = effectivePlan.checklist.filter((c) => !knownPhases.has(c.phase));
    if (otherItems.length > 0) {
      groups.push({ key: 'other', label: 'Other', items: otherItems });
    }
    return groups;
  }, [effectivePlan.checklist]);

  const done = effectivePlan.checklist.filter((c) => c.completed).length;
  const totalTasks = effectivePlan.checklist.length;
  const donePct = totalTasks === 0 ? 0 : Math.round((done / totalTasks) * 100);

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

  const action = `rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:border-teal-700 hover:bg-teal-50 ${FOCUS_RING}`;

  return (
    <section aria-labelledby="plan-heading" className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="plan-heading" className="text-lg font-semibold text-slate-900">
            Verified plan: {input.eventType}
          </h2>
          <p className="text-sm text-slate-600">
            {input.date} · {input.guests} guests
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            className={action}
            onClick={() =>
              downloadTextFile(
                exportFileName(effectiveResult, 'md'),
                planToMarkdown(effectiveResult),
                'text/markdown'
              )
            }
          >
            Export Markdown (.md)
          </button>
          <button
            type="button"
            className={action}
            onClick={() =>
              downloadTextFile(exportFileName(effectiveResult, 'json'), planToJson(effectiveResult), 'application/json')
            }
          >
            Export JSON (.json)
          </button>
          <button
            type="button"
            className={action}
            onClick={() =>
              downloadTextFile(
                exportFileName(effectiveResult, 'ics'),
                generateIcsContent(effectivePlan, input),
                'text/calendar'
              )
            }
          >
            Download Calendar (.ics)
          </button>
          <button type="button" className={action} onClick={() => window.print()}>
            Print / Save PDF
          </button>
        </div>
      </div>

      <p className="mt-3 text-sm text-slate-800">{finalPlan.summary}</p>

      <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="Allocated / Budget"
          value={`${formatMoney(metrics.totalAllocated, cur)} / ${formatMoney(input.budget, cur)}`}
        />
        <Kpi
          label={over ? 'Over budget by' : 'Remaining budget'}
          value={formatMoney(Math.abs(metrics.remainingBudget), cur)}
          tone={over ? 'bad' : 'good'}
        />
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
              ref={(el) => {
                tabRefs.current[t.id] = el;
              }}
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

      <div
        role="tabpanel"
        id="panel-schedule"
        aria-labelledby="tab-schedule"
        hidden={tab !== 'schedule'}
        tabIndex={0}
        className={`pt-4 ${FOCUS_RING}`}
      >
        <h3 className="hidden text-base font-semibold print:block">Schedule</h3>
        {sortedSchedule.length === 0 ? (
          <p className="text-sm text-slate-600">No schedule items in this plan.</p>
        ) : (
          <ol className="relative ml-2 space-y-4 border-l-2 border-teal-600 pl-5">
            {sortedSchedule.map((s, idx) => (
              <li key={`${s.id}-${idx}`} className="relative">
                <span
                  className="absolute -left-[27px] top-1.5 h-3 w-3 rounded-full border-2 border-teal-700 bg-white"
                  aria-hidden="true"
                />
                <p className="text-sm font-semibold text-teal-800">
                  {s.startTime} – {s.endTime}
                </p>
                <p className="font-medium text-slate-900">{s.title}</p>
                <p className="text-sm text-slate-700">
                  Owner: {s.owner} · Location: {s.location}
                </p>
                {s.notes && <p className="text-sm text-slate-600">{s.notes}</p>}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div
        role="tabpanel"
        id="panel-budget"
        aria-labelledby="tab-budget"
        hidden={tab !== 'budget'}
        tabIndex={0}
        className={`pt-4 ${FOCUS_RING}`}
      >
        <h3 className="hidden text-base font-semibold print:block">Budget Split</h3>
        {effectivePlan.budgetSplit.length === 0 ? (
          <p className="text-sm text-slate-600">No budget line items in this plan.</p>
        ) : (
          <>
            {budgetOverflowIssue && (
              <div
                role="alert"
                className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-700 bg-red-50 p-4 text-sm text-red-900 print:hidden"
              >
                <p>
                  <strong>Budget overflow:</strong> {budgetOverflowIssue.message}
                </p>
                <button
                  type="button"
                  disabled={running || !onAskDevilsAdvocate}
                  onClick={() => {
                    setEditingCell(null);
                    const overflowScenario = `Budget overflow after user edits: allocated ${formatMoneyPlain(
                      metrics.totalAllocated,
                      cur
                    )} exceeds the ${formatMoneyPlain(input.budget, cur)} budget by ${formatMoneyPlain(
                      Math.abs(metrics.remainingBudget),
                      cur
                    )}. Rebalance or trim flexible items so total estimatedCost is at most ${formatMoneyPlain(
                      input.budget,
                      cur
                    )}.`;
                    onAskDevilsAdvocate?.(overflowScenario);
                  }}
                  className={`rounded-md bg-red-800 px-3 py-1.5 font-semibold text-white hover:bg-red-900 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
                >
                  Ask Devil&apos;s Advocate to Fix
                </button>
              </div>
            )}

            {invalidCostIssue && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-700 bg-red-50 p-3 text-sm text-red-900 print:hidden"
              >
                <strong>Invalid cost:</strong> {invalidCostIssue.message}
              </div>
            )}

            <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">Category breakdown</h3>
                <span className="text-xs font-medium text-slate-600">
                  Total allocated: {formatMoney(metrics.totalAllocated, cur)}
                </span>
              </div>
              <div
                role="img"
                aria-label={breakdownAriaLabel}
                className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200"
              >
                {categoryBreakdown.map((cat) => (
                  <div
                    key={cat.category}
                    className={`h-full ${cat.colorClass} border-r border-white last:border-r-0`}
                    style={{ width: `${cat.sharePercent}%` }}
                    title={`${cat.category}: ${formatMoney(cat.amount, cur)} (${Math.round(cat.sharePercent)}%)`}
                  />
                ))}
              </div>
              {categoryBreakdown.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700">
                  {categoryBreakdown.map((cat) => (
                    <li key={cat.category} className="flex items-center gap-1.5">
                      <span className={`inline-block h-2.5 w-2.5 rounded-full ${cat.colorClass}`} aria-hidden="true" />
                      <span className="font-medium text-slate-900">{cat.category}</span>
                      <span>
                        {formatMoney(cat.amount, cur)} ({Math.round(cat.sharePercent)}%)
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full min-w-[640px] text-left text-sm print:min-w-0">
                <caption className="sr-only">Budget split by category and item</caption>
                <thead>
                  <tr className="border-b border-slate-300 text-slate-700">
                    <th scope="col" className="py-2 pr-3 font-semibold">Category</th>
                    <th scope="col" className="py-2 pr-3 font-semibold">Item</th>
                    <th scope="col" className="py-2 pr-3 font-semibold">Priority</th>
                    <th scope="col" className="py-2 pr-3 font-semibold">Rationale</th>
                    <th scope="col" className="py-2 text-right font-semibold">Cost</th>
                  </tr>
                </thead>
                <tbody>
                  {effectivePlan.budgetSplit.map((b, idx) => {
                    const rowKey = `${b.id}-${idx}`;
                    const costInputId = `budget-cost-${idx}-${b.id}`;
                    const isEditing =
                      editingCell !== null && editingCell.plan === finalPlan && editingCell.rowKey === rowKey;
                    const displayValue = isEditing ? editingCell.raw : String(b.estimatedCost);
                    const isInvalidCost =
                      typeof b.estimatedCost !== 'number' || !Number.isFinite(b.estimatedCost) || b.estimatedCost <= 0;

                    return (
                      <tr key={rowKey} className="border-b border-slate-200 align-top">
                        <td className="py-2 pr-3 text-slate-900">{b.category}</td>
                        <td className="py-2 pr-3 text-slate-900">{b.item}</td>
                        <td className="py-2 pr-3">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-xs font-medium ${
                              b.priority === 'essential'
                                ? 'border-teal-700 bg-teal-50 text-teal-900'
                                : 'border-slate-400 bg-slate-50 text-slate-800'
                            }`}
                          >
                            {b.priority}
                          </span>
                        </td>
                        <td className="py-2 pr-3 text-slate-700">{b.rationale}</td>
                        <td className="py-2 text-right tabular-nums text-slate-900">
                          <label htmlFor={costInputId} className="sr-only">
                            Estimated cost for {b.item} ({cur})
                          </label>
                          <input
                            id={costInputId}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step={100}
                            disabled={running}
                            value={displayValue}
                            aria-invalid={isInvalidCost}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setEditingCell({ plan: finalPlan, rowKey, raw });
                              const parsed = raw.trim() === '' ? 0 : Number(raw);
                              const nextCost = Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
                              if (onUpdateBudgetCost) {
                                onUpdateBudgetCost(idx, nextCost);
                              } else {
                                setLocalEdit((prev) => ({
                                  plan: finalPlan,
                                  costs: {
                                    ...(prev && prev.plan === finalPlan ? prev.costs : {}),
                                    [idx]: nextCost,
                                  },
                                }));
                              }
                            }}
                            onBlur={() => setEditingCell(null)}
                            className={`w-28 rounded-md border bg-white px-2 py-1 text-right text-sm tabular-nums text-slate-900 disabled:cursor-not-allowed disabled:opacity-60 print:hidden ${
                              isInvalidCost ? 'border-red-700' : 'border-slate-300'
                            } ${FOCUS_RING}`}
                          />
                          <span className="hidden print:inline">{formatMoney(b.estimatedCost, cur)}</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="font-bold text-slate-900">
                    <th scope="row" colSpan={4} className="py-3 pr-3 text-left">
                      Total
                    </th>
                    <td className="py-3 text-right tabular-nums">{formatMoney(metrics.totalAllocated, cur)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </div>

      <div
        role="tabpanel"
        id="panel-checklist"
        aria-labelledby="tab-checklist"
        hidden={tab !== 'checklist'}
        tabIndex={0}
        className={`pt-4 ${FOCUS_RING}`}
      >
        <h3 className="hidden text-base font-semibold print:block">Checklist</h3>
        {totalTasks === 0 ? (
          <p className="text-sm text-slate-600">No checklist tasks in this plan.</p>
        ) : (
          <>
            <div className="mb-4">
              <p className="text-sm font-medium text-slate-900" aria-live="polite">
                {done} of {totalTasks} tasks complete ({donePct}%)
              </p>
              <div
                className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-label="Checklist completion"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={donePct}
              >
                <div className="h-full bg-teal-600" style={{ width: `${donePct}%` }} />
              </div>
            </div>
            {checklistGroups.map((group) => (
              <fieldset key={group.key} className="mb-5">
                <legend className="mb-2 text-sm font-semibold uppercase tracking-wide text-slate-700">
                  {group.label}
                </legend>
                <ul className="space-y-2">
                  {group.items.map((c, idx) => {
                    const inputId = `chk-${group.key}-${idx}-${c.id}`;
                    const metaId = `${inputId}-meta`;
                    return (
                      <li key={`${c.id}-${idx}`} className="flex items-start gap-3">
                        <input
                          id={inputId}
                          type="checkbox"
                          checked={c.completed}
                          aria-describedby={metaId}
                          onChange={(e) => onToggleChecklist(c.id, e.target.checked)}
                          className={`mt-1 h-4 w-4 rounded border-slate-400 accent-teal-700 ${FOCUS_RING}`}
                        />
                        <label htmlFor={inputId} className="text-sm text-slate-900">
                          <span className={c.completed ? 'line-through decoration-slate-500' : ''}>{c.task}</span>
                          <span id={metaId} className="block text-xs text-slate-600">
                            {c.owner} · {c.dueOffset}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </fieldset>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
