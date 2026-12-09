import {
  BUDGET_EPSILON,
  BUDGET_UNDERUTILIZED_RATIO,
  BUFFER_GAP_MINUTES,
  MAX_CONTINUOUS_BLOCK_MINUTES,
  REQUIRED_CHECKLIST_PHASES,
} from '../constants/config';
import type {
  DeterministicIssue,
  EventInput,
  EventPlan,
  PlanMetrics,
  ScheduleItem,
} from '../types/planner';

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const BREAK_KEYWORD_PATTERN =
  /\b(break|buffer|rest|lunch|tea|coffee|snack|refreshment|intermission|downtime|transition|reset)\b/i;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Parses a strict 24-hour HH:MM string (00:00 to 23:59) into minutes since midnight.
 *
 * @param hhmm Time string in HH:MM format.
 * @returns Minutes since midnight, or null if the format or range is invalid.
 */
export function parseTimeToMinutes(hhmm: string): number | null {
  if (typeof hhmm !== 'string') {
    return null;
  }
  const match = TIME_PATTERN.exec(hhmm.trim());
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours * 60 + minutes;
}

function isBreakOrBufferItem(item: ScheduleItem): boolean {
  return BREAK_KEYWORD_PATTERN.test(item.title) || BREAK_KEYWORD_PATTERN.test(item.notes);
}

interface ParsedScheduleEntry {
  item: ScheduleItem;
  startMin: number;
  endMin: number;
}

/**
 * Pure deterministic audit engine checking budget, schedule, and checklist invariants.
 *
 * @param plan Candidate or verified event plan.
 * @param input Validated event brief input.
 * @returns Array of deterministic issues ordered by budget, schedule, and checklist checks.
 */
export function validatePlan(plan: EventPlan, input: EventInput): DeterministicIssue[] {
  const issues: DeterministicIssue[] = [];

  // 1. Check budget item costs
  const invalidCostItems = plan.budgetSplit.filter(
    (row) => typeof row.estimatedCost !== 'number' || !Number.isFinite(row.estimatedCost) || row.estimatedCost <= 0
  );

  if (invalidCostItems.length > 0) {
    const labels = invalidCostItems.map((row) => row.item || row.id).join(', ');
    issues.push({
      id: 'invalid_cost',
      severity: 'critical',
      category: 'budget',
      message: `Invalid or non-positive estimatedCost on budget item(s): ${labels}.`,
      fixHint: 'Ensure every budget row has a finite positive number for estimatedCost.',
    });
  }

  const totalAllocated = plan.budgetSplit.reduce((sum, row) => {
    if (typeof row.estimatedCost === 'number' && Number.isFinite(row.estimatedCost) && row.estimatedCost > 0) {
      return sum + row.estimatedCost;
    }
    return sum;
  }, 0);

  // 2. Budget overflow
  if (totalAllocated - input.budget > BUDGET_EPSILON) {
    const overage = round2(totalAllocated - input.budget);
    issues.push({
      id: 'budget_overflow',
      severity: 'critical',
      category: 'budget',
      message: `Total allocated cost (${round2(totalAllocated)} ${input.currency}) exceeds budget (${input.budget} ${input.currency}) by ${overage} ${input.currency}.`,
      fixHint: 'Reduce or trim flexible budget items so total estimatedCost is less than or equal to the target budget.',
    });
  }

  // 3. Budget underutilized (< 70%)
  if (input.budget > 0 && totalAllocated < input.budget * BUDGET_UNDERUTILIZED_RATIO) {
    const pct = round2((totalAllocated / input.budget) * 100);
    issues.push({
      id: 'budget_underutilized',
      severity: 'warning',
      category: 'budget',
      message: `Total allocated budget (${pct}%) is below 70% of the available ${input.budget} ${input.currency} budget.`,
      fixHint: 'Allocate realistic reserves, contingency, or quality upgrades to utilize 80%-98% of the budget.',
    });
  }

  // 4. Invalid schedule time format or ordering
  const validSchedule: ParsedScheduleEntry[] = [];
  const invalidScheduleItems: string[] = [];

  for (const item of plan.schedule) {
    const startMin = parseTimeToMinutes(item.startTime);
    const endMin = parseTimeToMinutes(item.endTime);
    if (startMin === null || endMin === null || endMin <= startMin) {
      invalidScheduleItems.push(`${item.title || item.id} (${item.startTime}-${item.endTime})`);
    } else {
      validSchedule.push({ item, startMin, endMin });
    }
  }

  if (invalidScheduleItems.length > 0) {
    issues.push({
      id: 'invalid_time_format',
      severity: 'critical',
      category: 'schedule',
      message: `Invalid time format or endTime <= startTime for: ${invalidScheduleItems.join(', ')}.`,
      fixHint: 'Use strict 24h HH:MM times (00:00-23:59) and ensure endTime is strictly after startTime.',
    });
  }

  // 5. Schedule overlaps (after sorting by startTime, tie-break endTime)
  const sortedSchedule = [...validSchedule].sort(
    (a, b) => a.startMin - b.startMin || a.endMin - b.endMin
  );

  if (sortedSchedule.length > 1) {
    const overlapPairs: string[] = [];
    let maxEndEntry = sortedSchedule[0];

    for (let i = 1; i < sortedSchedule.length; i += 1) {
      const curr = sortedSchedule[i];
      if (curr.startMin < maxEndEntry.endMin) {
        overlapPairs.push(
          `"${maxEndEntry.item.title}" (${maxEndEntry.item.startTime}-${maxEndEntry.item.endTime}) overlaps "${curr.item.title}" (${curr.item.startTime}-${curr.item.endTime})`
        );
      }
      if (curr.endMin > maxEndEntry.endMin) {
        maxEndEntry = curr;
      }
    }

    if (overlapPairs.length > 0) {
      issues.push({
        id: 'schedule_overlap',
        severity: 'critical',
        category: 'schedule',
        message: `Schedule overlap detected: ${overlapPairs.join('; ')}.`,
        fixHint: 'Adjust startTime and endTime values so no two schedule items overlap.',
      });
    }
  }

  // 6. Long continuous block (> 180 mins) with no break/buffer
  if (sortedSchedule.length > 0) {
    const longBlocks: string[] = [];
    let blockStart: number | null = null;
    let blockEnd: number | null = null;
    let blockTitles: string[] = [];

    const flushBlock = () => {
      if (blockStart !== null && blockEnd !== null) {
        const duration = blockEnd - blockStart;
        if (duration > MAX_CONTINUOUS_BLOCK_MINUTES) {
          longBlocks.push(`${blockTitles.join(' -> ')} (${duration} mins)`);
        }
      }
      blockStart = null;
      blockEnd = null;
      blockTitles = [];
    };

    for (const entry of sortedSchedule) {
      if (isBreakOrBufferItem(entry.item)) {
        flushBlock();
        continue;
      }

      if (blockStart === null || blockEnd === null) {
        blockStart = entry.startMin;
        blockEnd = entry.endMin;
        blockTitles = [entry.item.title];
        continue;
      }

      if (entry.startMin - blockEnd >= BUFFER_GAP_MINUTES) {
        flushBlock();
        blockStart = entry.startMin;
        blockEnd = entry.endMin;
        blockTitles = [entry.item.title];
      } else {
        blockEnd = Math.max(blockEnd, entry.endMin);
        blockTitles.push(entry.item.title);
      }
    }
    flushBlock();

    if (longBlocks.length > 0) {
      issues.push({
        id: 'long_block_no_buffer',
        severity: 'warning',
        category: 'schedule',
        message: `Continuous schedule exceeds ${MAX_CONTINUOUS_BLOCK_MINUTES} minutes without a break or buffer: ${longBlocks.join('; ')}.`,
        fixHint: 'Insert at least a 15-minute break, transition, or buffer block within stretches longer than 3 hours.',
      });
    }
  }

  // 7. Checklist coverage
  if (plan.checklist.length === 0) {
    issues.push({
      id: 'checklist_coverage',
      severity: 'critical',
      category: 'checklist',
      message: 'Checklist is empty; tasks are required across pre-event, day-of, and post-event phases.',
      fixHint: 'Add actionable checklist items covering pre-event, day-of, and post-event phases.',
    });
  } else {
    const presentPhases = new Set(plan.checklist.map((item) => item.phase));
    const missingPhases = REQUIRED_CHECKLIST_PHASES.filter((phase) => !presentPhases.has(phase));
    if (missingPhases.length > 0) {
      issues.push({
        id: 'checklist_coverage',
        severity: 'warning',
        category: 'checklist',
        message: `Checklist is missing task coverage for phase(s): ${missingPhases.join(', ')}.`,
        fixHint: `Add at least one checklist item for each missing phase: ${missingPhases.join(', ')}.`,
      });
    }
  }

  return issues;
}

/**
 * Computes summary metrics for a given EventPlan and EventInput.
 *
 * @param plan Candidate or verified event plan.
 * @param input Validated event brief input.
 * @returns Aggregated budget and schedule metrics.
 */
export function computePlanMetrics(plan: EventPlan, input: EventInput): PlanMetrics {
  const totalAllocated = round2(
    plan.budgetSplit.reduce((sum, row) => {
      if (typeof row.estimatedCost === 'number' && Number.isFinite(row.estimatedCost) && row.estimatedCost > 0) {
        return sum + row.estimatedCost;
      }
      return sum;
    }, 0)
  );

  const remainingBudget = round2(input.budget - totalAllocated);
  const utilizationPercent = input.budget > 0 ? round2((totalAllocated / input.budget) * 100) : 0;
  const costPerGuest = input.guests > 0 ? round2(totalAllocated / input.guests) : 0;

  let minStart = Infinity;
  let maxEnd = -Infinity;

  for (const item of plan.schedule) {
    const startMin = parseTimeToMinutes(item.startTime);
    const endMin = parseTimeToMinutes(item.endTime);
    if (startMin !== null && endMin !== null && endMin > startMin) {
      if (startMin < minStart) minStart = startMin;
      if (endMin > maxEnd) maxEnd = endMin;
    }
  }

  const totalDurationMinutes =
    Number.isFinite(minStart) && Number.isFinite(maxEnd) && maxEnd > minStart
      ? maxEnd - minStart
      : 0;

  return {
    totalAllocated,
    remainingBudget,
    utilizationPercent,
    costPerGuest,
    totalDurationMinutes,
    scheduleCount: plan.schedule.length,
    checklistCount: plan.checklist.length,
  };
}
