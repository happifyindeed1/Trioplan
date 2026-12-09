import { formatMoney } from '../../utils/format';
import type { Currency } from '../../types/planner';
import { formatBreakdownAriaLabel, type CategorySlice } from './budgetHelpers';

/** Props for the {@link CategoryBreakdownBar} visual chart component. */
export interface CategoryBreakdownBarProps {
  breakdown: CategorySlice[];
  totalAllocated: number;
  currency: Currency;
}

/**
 * Accessible horizontal stacked bar and legend summarizing budget allocation by category.
 */
export function CategoryBreakdownBar({
  breakdown,
  totalAllocated,
  currency,
}: CategoryBreakdownBarProps) {
  return (
    <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Category breakdown</h3>
        <span className="text-xs font-medium text-slate-600">
          Total allocated: {formatMoney(totalAllocated, currency)}
        </span>
      </div>
      <div
        role="img"
        aria-label={formatBreakdownAriaLabel(breakdown)}
        className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-200"
      >
        {breakdown.map((cat) => (
          <div
            key={cat.category}
            className={`h-full ${cat.colorClass} border-r border-white last:border-r-0`}
            style={{ width: `${cat.sharePercent}%` }}
            title={`${cat.category}: ${formatMoney(cat.amount, currency)} (${Math.round(cat.sharePercent)}%)`}
          />
        ))}
      </div>
      {breakdown.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-700">
          {breakdown.map((cat) => (
            <li key={cat.category} className="flex items-center gap-1.5">
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${cat.colorClass}`} aria-hidden="true" />
              <span className="font-medium text-slate-900">{cat.category}</span>
              <span>
                {formatMoney(cat.amount, currency)} ({Math.round(cat.sharePercent)}%)
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
