import type { BudgetItem, Currency, EventInput, PlanMetrics } from '../../types/planner';
import { formatMoneyPlain } from '../../utils/format';
import { sumPositiveCosts } from '../../validators/planValidator';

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

/** Aggregated budget slice for the horizontal category breakdown bar. */
export interface CategorySlice {
  category: string;
  amount: number;
  sharePercent: number;
  colorClass: string;
}

/**
 * Computes sorted category totals and share percentages for positive budget rows.
 *
 * @param budgetSplit Line items in the event plan budget.
 * @returns Sorted category breakdown slices with deterministic color classes.
 */
export function computeCategoryBreakdown(budgetSplit: BudgetItem[]): CategorySlice[] {
  const totals = new Map<string, number>();
  for (const row of budgetSplit) {
    if (typeof row.estimatedCost !== 'number' || !Number.isFinite(row.estimatedCost) || row.estimatedCost <= 0) {
      continue;
    }
    const category = row.category.trim() || 'Uncategorized';
    totals.set(category, (totals.get(category) ?? 0) + row.estimatedCost);
  }
  const entries = [...totals.entries()].sort((a, b) => b[1] - a[1]);
  const totalPositive = sumPositiveCosts(budgetSplit);
  return entries.map(([category, amount], idx) => ({
    category,
    amount,
    sharePercent: totalPositive > 0 ? Math.round((amount / totalPositive) * 1000) / 10 : 0,
    colorClass: CATEGORY_COLORS[idx % CATEGORY_COLORS.length],
  }));
}

/**
 * Builds an accessible summary label describing the category breakdown chart.
 *
 * @param breakdown Precomputed category slices.
 * @returns Screen-reader-friendly summary text.
 */
export function formatBreakdownAriaLabel(breakdown: CategorySlice[]): string {
  if (breakdown.length === 0) {
    return 'Category breakdown: no positive costs allocated';
  }
  return `Category breakdown: ${breakdown
    .map((c) => `${c.category} ${Math.round(c.sharePercent)}%`)
    .join(', ')}`;
}

/**
 * Constructs a descriptive Chaos Mode prompt when inline user edits exceed the event budget.
 *
 * @param metrics Current computed plan metrics including totalAllocated and remainingBudget.
 * @param budget Maximum target budget from the event brief.
 * @param currency ISO currency code for formatting amounts.
 * @returns Descriptive scenario prompt for Devil's Advocate / Revise.
 */
export function buildBudgetOverflowScenario(
  metrics: PlanMetrics,
  budget: EventInput['budget'],
  currency: Currency
): string {
  return `Budget overflow after user edits: allocated ${formatMoneyPlain(
    metrics.totalAllocated,
    currency
  )} exceeds the ${formatMoneyPlain(budget, currency)} budget by ${formatMoneyPlain(
    Math.abs(metrics.remainingBudget),
    currency
  )}. Rebalance or trim flexible items so total estimatedCost is at most ${formatMoneyPlain(
    budget,
    currency
  )}.`;
}
