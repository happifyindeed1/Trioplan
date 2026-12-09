import { useMemo } from 'react';
import type { ScheduleItem } from '../../types/planner';
import { FOCUS_RING } from '../../utils/format';
import { parseTimeToMinutes } from '../../validators/planValidator';

/** Props for the {@link ScheduleTab} panel component. */
export interface ScheduleTabProps {
  schedule: ScheduleItem[];
  active: boolean;
}

/**
 * Displays the chronologically sorted event timeline inside the Schedule tabpanel.
 */
export function ScheduleTab({ schedule, active }: ScheduleTabProps) {
  const sortedSchedule = useMemo(
    () =>
      schedule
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
    [schedule]
  );

  return (
    <div
      role="tabpanel"
      id="panel-schedule"
      aria-labelledby="tab-schedule"
      hidden={!active}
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
  );
}
