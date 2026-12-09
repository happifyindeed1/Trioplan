import { useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { AgentRunResult, ChecklistItem } from '../types/planner';
import { computePlanMetrics, parseTimeToMinutes } from '../validators/planValidator';
import { downloadTextFile, exportFileName, planToJson, planToMarkdown } from '../utils/exportPlan';
import { FOCUS_RING, formatMoney } from '../utils/format';

interface PlanWorkspaceProps {
  result: AgentRunResult;
  onToggleChecklist: (itemId: string, completed: boolean) => void;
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

export function PlanWorkspace({ result, onToggleChecklist }: PlanWorkspaceProps) {
  const [tab, setTab] = useState<TabId>('schedule');
  const tabRefs = useRef<Record<TabId, HTMLButtonElement | null>>({
    schedule: null,
    budget: null,
    checklist: null,
  });
  const { input, finalPlan } = result;
  const cur = input.currency;
  const metrics = useMemo(() => computePlanMetrics(finalPlan, input), [finalPlan, input]);
  const util = Math.max(0, Math.min(100, Math.round(metrics.utilizationPercent)));
  const over = metrics.remainingBudget < 0;

  const sortedSchedule = useMemo(
    () =>
      finalPlan.schedule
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
    [finalPlan.schedule]
  );

  const checklistGroups = useMemo(() => {
    const knownPhases = new Set<string>(PHASES.map((p) => p.key));
    const groups: { key: string; label: string; items: ChecklistItem[] }[] = [];
    for (const phase of PHASES) {
      const items = finalPlan.checklist.filter((c) => c.phase === phase.key);
      if (items.length > 0) groups.push({ key: phase.key, label: phase.label, items });
    }
    const otherItems = finalPlan.checklist.filter((c) => !knownPhases.has(c.phase));
    if (otherItems.length > 0) {
      groups.push({ key: 'other', label: 'Other', items: otherItems });
    }
    return groups;
  }, [finalPlan.checklist]);

  const done = finalPlan.checklist.filter((c) => c.completed).length;
  const totalTasks = finalPlan.checklist.length;
  const donePct = totalTasks === 0 ? 0 : Math.round((done / totalTasks) * 100);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const idx = TABS.findIndex((t) => t.id === tab);
    let next = idx;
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
            onClick={() => downloadTextFile(exportFileName(result, 'md'), planToMarkdown(result), 'text/markdown')}
          >
            Export Markdown (.md)
          </button>
          <button
            type="button"
            className={action}
            onClick={() => downloadTextFile(exportFileName(result, 'json'), planToJson(result), 'application/json')}
          >
            Export JSON (.json)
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
        {finalPlan.budgetSplit.length === 0 ? (
          <p className="text-sm text-slate-600">No budget line items in this plan.</p>
        ) : (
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
                {finalPlan.budgetSplit.map((b, idx) => (
                  <tr key={`${b.id}-${idx}`} className="border-b border-slate-200 align-top">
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
                      {formatMoney(b.estimatedCost, cur)}
                    </td>
                  </tr>
                ))}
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
