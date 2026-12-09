import { useMemo, useState } from 'react';
import { BUDGET_COST_INPUT_STEP } from '../../constants/config';
import type { DeterministicIssue, EventInput, EventPlan, PlanMetrics } from '../../types/planner';
import { FOCUS_RING, formatMoney } from '../../utils/format';
import {
  buildBudgetOverflowScenario,
  computeCategoryBreakdown,
} from './budgetHelpers';
import { CategoryBreakdownBar } from './CategoryBreakdownBar';

/** Props for the {@link BudgetTab} panel component. */
export interface BudgetTabProps {
  finalPlan: EventPlan;
  effectivePlan: EventPlan;
  input: EventInput;
  metrics: PlanMetrics;
  liveIssues: DeterministicIssue[];
  active: boolean;
  running: boolean;
  onCostChange: (itemIndex: number, nextCost: number) => void;
  onAskDevilsAdvocate?: (scenario: string) => void;
}

/**
 * Renders the Budget Split tabpanel with live overflow/validation alerts,
 * category breakdown bar, and inline cost editing table.
 */
export function BudgetTab({
  finalPlan,
  effectivePlan,
  input,
  metrics,
  liveIssues,
  active,
  running,
  onCostChange,
  onAskDevilsAdvocate,
}: BudgetTabProps) {
  const [editingCell, setEditingCell] = useState<{ plan: EventPlan; rowKey: string; raw: string } | null>(null);
  const cur = input.currency;
  const budgetOverflowIssue = liveIssues.find((i) => i.id === 'budget_overflow');
  const invalidCostIssue = liveIssues.find((i) => i.id === 'invalid_cost');
  const categoryBreakdown = useMemo(() => computeCategoryBreakdown(effectivePlan.budgetSplit), [effectivePlan.budgetSplit]);

  return (
    <div
      role="tabpanel"
      id="panel-budget"
      aria-labelledby="tab-budget"
      hidden={!active}
      tabIndex={0}
      className={`pt-4 ${FOCUS_RING}`}
    >
      <h3 className="hidden text-base font-semibold print:block">Budget Split</h3>
      {effectivePlan.budgetSplit.length === 0 ? (
        <p className="text-sm text-slate-600">No budget line items in this plan.</p>
      ) : (
        <>
          {budgetOverflowIssue && (
            <div role="alert" className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-700 bg-red-50 p-4 text-sm text-red-900 print:hidden">
              <p><strong>Budget overflow:</strong> {budgetOverflowIssue.message}</p>
              <button
                type="button"
                disabled={running || !onAskDevilsAdvocate}
                onClick={() => {
                  setEditingCell(null);
                  onAskDevilsAdvocate?.(buildBudgetOverflowScenario(metrics, input.budget, cur));
                }}
                className={`rounded-md bg-red-800 px-3 py-1.5 font-semibold text-white hover:bg-red-900 disabled:cursor-not-allowed disabled:opacity-60 ${FOCUS_RING}`}
              >
                Ask Devil&apos;s Advocate to Fix
              </button>
            </div>
          )}

          {invalidCostIssue && (
            <div role="alert" className="mb-4 rounded-lg border border-red-700 bg-red-50 p-3 text-sm text-red-900 print:hidden">
              <strong>Invalid cost:</strong> {invalidCostIssue.message}
            </div>
          )}

          <CategoryBreakdownBar
            breakdown={categoryBreakdown}
            totalAllocated={metrics.totalAllocated}
            currency={cur}
          />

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
                  const isEditing = editingCell !== null && editingCell.plan === finalPlan && editingCell.rowKey === rowKey;
                  const displayValue = isEditing ? editingCell.raw : String(b.estimatedCost);
                  const isInvalidCost = typeof b.estimatedCost !== 'number' || !Number.isFinite(b.estimatedCost) || b.estimatedCost <= 0;

                  return (
                    <tr key={rowKey} className="border-b border-slate-200 align-top">
                      <td className="py-2 pr-3 text-slate-900">{b.category}</td>
                      <td className="py-2 pr-3 text-slate-900">{b.item}</td>
                      <td className="py-2 pr-3">
                        <span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${b.priority === 'essential' ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-slate-400 bg-slate-50 text-slate-800'}`}>
                          {b.priority}
                        </span>
                      </td>
                      <td className="py-2 pr-3 text-slate-700">{b.rationale}</td>
                      <td className="py-2 text-right tabular-nums text-slate-900">
                        <label htmlFor={costInputId} className="sr-only">Estimated cost for {b.item} ({cur})</label>
                        <input
                          id={costInputId}
                          type="number"
                          inputMode="decimal"
                          min={0}
                          step={BUDGET_COST_INPUT_STEP}
                          disabled={running}
                          value={displayValue}
                          aria-invalid={isInvalidCost}
                          onChange={(e) => {
                            const raw = e.target.value;
                            setEditingCell({ plan: finalPlan, rowKey, raw });
                            const parsed = raw.trim() === '' ? 0 : Number(raw);
                            onCostChange(idx, Number.isFinite(parsed) && parsed >= 0 ? parsed : 0);
                          }}
                          onBlur={() => setEditingCell(null)}
                          className={`w-28 rounded-md border bg-white px-2 py-1 text-right text-sm tabular-nums text-slate-900 disabled:cursor-not-allowed disabled:opacity-60 print:hidden ${isInvalidCost ? 'border-red-700' : 'border-slate-300'} ${FOCUS_RING}`}
                        />
                        <span className="hidden print:inline">{formatMoney(b.estimatedCost, cur)}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="font-bold text-slate-900">
                  <th scope="row" colSpan={4} className="py-3 pr-3 text-left">Total</th>
                  <td className="py-3 text-right tabular-nums">{formatMoney(metrics.totalAllocated, cur)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
