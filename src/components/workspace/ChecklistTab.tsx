import { useMemo } from 'react';
import { REQUIRED_CHECKLIST_PHASES } from '../../constants/config';
import type { ChecklistItem } from '../../types/planner';
import { FOCUS_RING } from '../../utils/format';

const PHASE_LABELS: Record<ChecklistItem['phase'], string> = {
  'pre-event': 'Pre-event',
  'day-of': 'Day-of',
  'post-event': 'Post-event',
};

const PHASES: { key: ChecklistItem['phase']; label: string }[] = REQUIRED_CHECKLIST_PHASES.map(
  (key) => ({ key, label: PHASE_LABELS[key] })
);

/** Props for the {@link ChecklistTab} panel component. */
export interface ChecklistTabProps {
  checklist: ChecklistItem[];
  active: boolean;
  onToggleChecklist: (itemId: string, completed: boolean) => void;
}

/**
 * Renders the phase-grouped interactive checklist and completion progress bar.
 */
export function ChecklistTab({ checklist, active, onToggleChecklist }: ChecklistTabProps) {
  const checklistGroups = useMemo(() => {
    const knownPhases = new Set<string>(PHASES.map((p) => p.key));
    const groups: { key: string; label: string; items: ChecklistItem[] }[] = [];
    for (const phase of PHASES) {
      const items = checklist.filter((c) => c.phase === phase.key);
      if (items.length > 0) groups.push({ key: phase.key, label: phase.label, items });
    }
    const otherItems = checklist.filter((c) => !knownPhases.has(c.phase));
    if (otherItems.length > 0) {
      groups.push({ key: 'other', label: 'Other', items: otherItems });
    }
    return groups;
  }, [checklist]);

  const done = checklist.filter((c) => c.completed).length;
  const totalTasks = checklist.length;
  const donePct = totalTasks === 0 ? 0 : Math.round((done / totalTasks) * 100);

  return (
    <div
      role="tabpanel"
      id="panel-checklist"
      aria-labelledby="tab-checklist"
      hidden={!active}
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
  );
}
