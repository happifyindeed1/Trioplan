import type { AgentRunResult } from '../../types/planner';
import { generateIcsContent } from '../../utils/exportIcs';
import { downloadTextFile, exportFileName, planToJson, planToMarkdown } from '../../utils/exportPlan';
import { FOCUS_RING } from '../../utils/format';

/** Props for the {@link ExportActions} toolbar component. */
export interface ExportActionsProps {
  effectiveResult: AgentRunResult;
}

/**
 * Renders plan export action buttons (Markdown, JSON, RFC 5545 .ics calendar, and Print/PDF).
 */
export function ExportActions({ effectiveResult }: ExportActionsProps) {
  const actionClass = `rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 hover:border-teal-700 hover:bg-teal-50 ${FOCUS_RING}`;
  const { finalPlan, input } = effectiveResult;

  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <button
        type="button"
        className={actionClass}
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
        className={actionClass}
        onClick={() =>
          downloadTextFile(
            exportFileName(effectiveResult, 'json'),
            planToJson(effectiveResult),
            'application/json'
          )
        }
      >
        Export JSON (.json)
      </button>
      <button
        type="button"
        className={actionClass}
        onClick={() =>
          downloadTextFile(
            exportFileName(effectiveResult, 'ics'),
            generateIcsContent(finalPlan, input),
            'text/calendar'
          )
        }
      >
        Download Calendar (.ics)
      </button>
      <button type="button" className={actionClass} onClick={() => window.print()}>
        Print / Save PDF
      </button>
    </div>
  );
}
