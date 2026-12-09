/** Props for the {@link MetricCard} summary statistic card component. */
export interface MetricCardProps {
  label: string;
  value: string;
  tone?: 'good' | 'bad';
  size?: 'md' | 'lg';
}

/**
 * Renders a label-value metric card inside a definition list (`<dl>`).
 *
 * @param props Card display props (`label`, `value`, optional `tone` and `size`).
 * @returns Metric card element.
 */
export function MetricCard({ label, value, tone, size = 'md' }: MetricCardProps) {
  const valueSizeClass = size === 'lg' ? 'text-xl' : 'text-lg';
  const toneClass =
    tone === 'bad' ? 'text-red-800' : tone === 'good' ? 'text-teal-800' : 'text-slate-900';

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
      <dt className="text-xs font-medium text-slate-600">{label}</dt>
      <dd className={`mt-1 font-semibold ${valueSizeClass} ${toneClass}`}>{value}</dd>
    </div>
  );
}
