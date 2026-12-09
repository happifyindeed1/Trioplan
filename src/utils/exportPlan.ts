import {
  BLOB_REVOKE_DELAY_MS,
  EXPORT_SLUG_MAX_LENGTH,
  REQUIRED_CHECKLIST_PHASES,
} from '../constants/config';
import type { AgentRunResult, ChecklistItem } from '../types/planner';
import { computePlanMetrics } from '../validators/planValidator';
import { formatMoneyPlain } from './format';

function esc(text: string): string {
  return text.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function inlineText(text: string): string {
  return text.replace(/\r?\n+/g, ' ').trim();
}

const PHASE_LABELS: Record<ChecklistItem['phase'], string> = {
  'pre-event': 'Pre-event',
  'day-of': 'Day-of',
  'post-event': 'Post-event',
};

const PHASES: { key: ChecklistItem['phase']; label: string }[] = REQUIRED_CHECKLIST_PHASES.map(
  (key) => ({ key, label: PHASE_LABELS[key] })
);

/**
 * Formats an AgentRunResult into a readable Markdown report.
 *
 * @param result Full TrioPlan run result.
 * @returns Markdown document string.
 */
export function planToMarkdown(result: AgentRunResult): string {
  const { input, finalPlan, finalAudit } = result;
  const cur = input.currency;
  const metrics = computePlanMetrics(finalPlan, input);
  const lines: string[] = [];

  lines.push(`# ${inlineText(input.eventType)} - Verified Event Plan`);
  lines.push('');
  lines.push(`- **Date:** ${input.date}`);
  lines.push(`- **Guests:** ${input.guests}`);
  lines.push(`- **Budget:** ${formatMoneyPlain(input.budget, cur)}`);
  lines.push(`- **Allocated:** ${formatMoneyPlain(metrics.totalAllocated, cur)}`);
  lines.push(`- **Remaining:** ${formatMoneyPlain(metrics.remainingBudget, cur)}`);
  lines.push(`- **Cost per Guest:** ${formatMoneyPlain(metrics.costPerGuest, cur)}`);
  lines.push(`- **Utilization:** ${Math.round(metrics.utilizationPercent)}%`);
  lines.push(
    `- **Devil's Advocate:** ${finalAudit.approved ? 'Approved' : 'Not approved'} (risk ${finalAudit.riskScore}/100), ${result.revisionsUsed} revision(s)`
  );
  if (input.notes) lines.push(`- **Notes:** ${inlineText(input.notes)}`);
  lines.push('');
  lines.push(finalPlan.summary);
  lines.push('');

  lines.push('## Schedule');
  lines.push('');
  lines.push('| Time | Activity | Owner | Location | Notes |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const s of finalPlan.schedule) {
    lines.push(
      `| ${esc(s.startTime)} - ${esc(s.endTime)} | ${esc(s.title)} | ${esc(s.owner)} | ${esc(s.location)} | ${esc(s.notes)} |`
    );
  }
  lines.push('');

  lines.push('## Budget Split');
  lines.push('');
  lines.push('| Category | Item | Priority | Rationale | Cost |');
  lines.push('| --- | --- | --- | --- | ---: |');
  for (const b of finalPlan.budgetSplit) {
    lines.push(
      `| ${esc(b.category)} | ${esc(b.item)} | ${b.priority} | ${esc(b.rationale)} | ${formatMoneyPlain(b.estimatedCost, cur)} |`
    );
  }
  lines.push(`| **Total** | | | | **${formatMoneyPlain(metrics.totalAllocated, cur)}** |`);
  lines.push('');

  lines.push('## Checklist');
  const knownPhases = new Set<string>(PHASES.map((p) => p.key));
  for (const phase of PHASES) {
    const items = finalPlan.checklist.filter((c) => c.phase === phase.key);
    if (items.length === 0) continue;
    lines.push('');
    lines.push(`### ${phase.label}`);
    lines.push('');
    for (const c of items) {
      lines.push(
        `- [${c.completed ? 'x' : ' '}] ${inlineText(c.task)} (${inlineText(c.owner)}, ${inlineText(c.dueOffset)})`
      );
    }
  }
  const otherItems = finalPlan.checklist.filter((c) => !knownPhases.has(c.phase));
  if (otherItems.length > 0) {
    lines.push('');
    lines.push('### Other');
    lines.push('');
    for (const c of otherItems) {
      lines.push(
        `- [${c.completed ? 'x' : ' '}] ${inlineText(c.task)} (${inlineText(c.owner)}, ${inlineText(c.dueOffset)})`
      );
    }
  }

  if (result.changesMade.length > 0) {
    lines.push('');
    lines.push("## Changes Forced by Devil's Advocate");
    lines.push('');
    for (const c of result.changesMade) lines.push(`- ${inlineText(c)}`);
  }
  lines.push('');
  return lines.join('\n');
}

/**
 * Serializes an AgentRunResult as formatted JSON.
 *
 * @param result Full TrioPlan run result.
 * @returns Indented JSON string.
 */
export function planToJson(result: AgentRunResult): string {
  return JSON.stringify(result, null, 2);
}

/**
 * Builds a filesystem-safe export filename for a TrioPlan run.
 *
 * @param result Full TrioPlan run result.
 * @param ext Target export file extension.
 * @returns Safe filename string.
 */
export function exportFileName(result: AgentRunResult, ext: 'md' | 'json' | 'ics'): string {
  const slug =
    result.input.eventType
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, EXPORT_SLUG_MAX_LENGTH) || 'event';
  return `trioplan-${slug}-${result.input.date}.${ext}`;
}

/**
 * Triggers a browser file download from an in-memory text payload.
 *
 * @param filename Suggested download filename.
 * @param content File contents.
 * @param mime MIME type without charset suffix.
 */
export function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), BLOB_REVOKE_DELAY_MS);
}
