/** Supported currency codes across TrioPlan event briefs and budgets. */
export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP';

/** Sanitized user event brief submitted to the TrioPlan pipeline. */
export interface EventInput {
  eventType: string;
  date: string;
  budget: number;
  guests: number;
  currency: Currency;
  notes?: string;
}

/** Strategic blueprint produced by the Mastermind agent. */
export interface MastermindOutput {
  eventSummary: string;
  strategyNotes: string;
  budgetGuidelines: {
    category: string;
    targetPercent: number;
  }[];
  tasks: {
    id: string;
    area: 'schedule' | 'budget' | 'checklist';
    instruction: string;
  }[];
}

/** Single chronological block in an event schedule. */
export interface ScheduleItem {
  id: string;
  startTime: string;
  endTime: string;
  title: string;
  owner: string;
  location: string;
  notes: string;
}

/** Single itemized cost row in an event budget split. */
export interface BudgetItem {
  id: string;
  category: string;
  item: string;
  estimatedCost: number;
  priority: 'essential' | 'flexible';
  rationale: string;
}

/** Single actionable task in the 3-phase event checklist. */
export interface ChecklistItem {
  id: string;
  task: string;
  phase: 'pre-event' | 'day-of' | 'post-event';
  owner: string;
  dueOffset: string;
  completed: boolean;
}

/** Complete operational event plan produced and revised by Workhorse. */
export interface EventPlan {
  schedule: ScheduleItem[];
  budgetSplit: BudgetItem[];
  checklist: ChecklistItem[];
  summary: string;
}

/** Rule violation detected by the deterministic TypeScript plan validator. */
export interface DeterministicIssue {
  id: string;
  severity: 'critical' | 'warning';
  category: 'budget' | 'schedule' | 'checklist';
  message: string;
  fixHint: string;
}

/** Skeptical operational audit produced by Devil's Advocate. */
export interface DevilsAdvocateReport {
  approved: boolean;
  riskScore: number;
  verdict: string;
  issuesFound: {
    severity: 'critical' | 'warning';
    category: 'budget' | 'schedule' | 'checklist' | 'logistics';
    issue: string;
    requiredFix: string;
  }[];
  strengths: string[];
}

/** Timestamped activity log entry rendered in the Agent War Room. */
export interface WarRoomLog {
  id: string;
  timestamp: string;
  agent: 'Mastermind' | 'Workhorse' | 'Validator' | 'DevilsAdvocate';
  stage: string;
  status: 'running' | 'passed' | 'rejected' | 'fixed';
  summary: string;
  payload?: unknown;
}

/** Full output returned by a completed TrioPlan multi-agent run. */
export interface AgentRunResult {
  input: EventInput;
  mastermind: MastermindOutput;
  draft1: EventPlan;
  audit1: DevilsAdvocateReport;
  deterministicIssuesDraft1: DeterministicIssue[];
  finalPlan: EventPlan;
  finalAudit: DevilsAdvocateReport;
  deterministicIssuesFinal: DeterministicIssue[];
  revisionsUsed: number;
  logs: WarRoomLog[];
  changesMade: string[];
}

/** Supported agent action routes accepted by POST /api/agent. */
export type AgentAction = 'mastermind' | 'workhorse' | 'devils_advocate' | 'revise';

/** Aggregated budget and timeline summary metrics computed from an EventPlan. */
export interface PlanMetrics {
  totalAllocated: number;
  remainingBudget: number;
  utilizationPercent: number;
  costPerGuest: number;
  totalDurationMinutes: number;
  scheduleCount: number;
  checklistCount: number;
}

/** Payload returned by Workhorse when running in Revision Mode. */
export interface ReviseOutput {
  plan: EventPlan;
  changesMade: string[];
}

/** Output returned after adapting and re-auditing a plan under Chaos Mode. */
export interface ChaosRunResult {
  plan: EventPlan;
  audit: DevilsAdvocateReport;
  deterministicIssues: DeterministicIssue[];
  changesMade: string[];
  logs: WarRoomLog[];
}
