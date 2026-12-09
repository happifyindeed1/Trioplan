export type Currency = 'INR' | 'USD' | 'EUR' | 'GBP';

export interface EventInput {
  eventType: string;
  date: string;
  budget: number;
  guests: number;
  currency: Currency;
  notes?: string;
}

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

export interface ScheduleItem {
  id: string;
  startTime: string;
  endTime: string;
  title: string;
  owner: string;
  location: string;
  notes: string;
}

export interface BudgetItem {
  id: string;
  category: string;
  item: string;
  estimatedCost: number;
  priority: 'essential' | 'flexible';
  rationale: string;
}

export interface ChecklistItem {
  id: string;
  task: string;
  phase: 'pre-event' | 'day-of' | 'post-event';
  owner: string;
  dueOffset: string;
  completed: boolean;
}

export interface EventPlan {
  schedule: ScheduleItem[];
  budgetSplit: BudgetItem[];
  checklist: ChecklistItem[];
  summary: string;
}

export interface DeterministicIssue {
  id: string;
  severity: 'critical' | 'warning';
  category: 'budget' | 'schedule' | 'checklist';
  message: string;
  fixHint: string;
}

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

export interface WarRoomLog {
  id: string;
  timestamp: string;
  agent: 'Mastermind' | 'Workhorse' | 'Validator' | 'DevilsAdvocate';
  stage: string;
  status: 'running' | 'passed' | 'rejected' | 'fixed';
  summary: string;
  payload?: unknown;
}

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

export type AgentAction = 'mastermind' | 'workhorse' | 'devils_advocate' | 'revise';

export interface PlanMetrics {
  totalAllocated: number;
  remainingBudget: number;
  utilizationPercent: number;
  costPerGuest: number;
  totalDurationMinutes: number;
  scheduleCount: number;
  checklistCount: number;
}

export interface ReviseOutput {
  plan: EventPlan;
  changesMade: string[];
}

export interface ChaosRunResult {
  plan: EventPlan;
  audit: DevilsAdvocateReport;
  deterministicIssues: DeterministicIssue[];
  changesMade: string[];
  logs: WarRoomLog[];
}
