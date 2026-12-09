import type { ChecklistItem, Currency } from '../types/planner';

/** Supported currency codes accepted by TrioPlan forms and validators. */
export const VALID_CURRENCIES: readonly Currency[] = ['INR', 'USD', 'EUR', 'GBP'] as const;

/** Default currency used when none is specified. */
export const DEFAULT_CURRENCY: Currency = 'INR';

/** Minimum character length for an event type description. */
export const MIN_EVENT_TYPE_LENGTH = 3;

/** Maximum character length for an event type description. */
export const MAX_EVENT_TYPE_LENGTH = 120;

/** Minimum allowed event budget across supported currencies. */
export const MIN_BUDGET = 100;

/** Maximum allowed event budget across supported currencies. */
export const MAX_BUDGET = 100_000_000;

/** Minimum allowed guest count. */
export const MIN_GUESTS = 1;

/** Maximum allowed guest count. */
export const MAX_GUESTS = 50_000;

/** Maximum character length for optional event brief notes. */
export const MAX_NOTES_LENGTH = 300;

/** Maximum character length permitted in the notes textarea before client trim/validation. */
export const NOTES_TEXTAREA_MAX_LENGTH = 400;

/** Minimum character length for a Chaos Mode disruption scenario. */
export const MIN_CHAOS_SCENARIO_LENGTH = 3;

/** Maximum character length for a Chaos Mode disruption scenario sent to the API. */
export const MAX_CHAOS_SCENARIO_LENGTH = 500;

/** Maximum character length permitted in the Chaos Mode text input. */
export const CHAOS_INPUT_MAX_LENGTH = 200;

/** Maximum continuous schedule duration (minutes) allowed without a break or buffer. */
export const MAX_CONTINUOUS_BLOCK_MINUTES = 180;

/** Minimum gap (minutes) that counts as an implicit transition buffer between blocks. */
export const BUFFER_GAP_MINUTES = 15;

/** Minimum budget allocation ratio before triggering an underutilization warning. */
export const BUDGET_UNDERUTILIZED_RATIO = 0.7;

/** Floating-point tolerance used when comparing total allocated cost against budget. */
export const BUDGET_EPSILON = 1e-6;

/** Required operational phases for a complete event checklist. */
export const REQUIRED_CHECKLIST_PHASES: readonly ChecklistItem['phase'][] = [
  'pre-event',
  'day-of',
  'post-event',
] as const;

/** Human-readable labels for each required checklist phase. */
export const CHECKLIST_PHASE_LABELS: Readonly<Record<ChecklistItem['phase'], string>> = {
  'pre-event': 'Pre-event',
  'day-of': 'Day-of',
  'post-event': 'Post-event',
};

/** Ordered checklist phase metadata shared across UI tabs and Markdown exports. */
export const CHECKLIST_PHASES: readonly { key: ChecklistItem['phase']; label: string }[] =
  REQUIRED_CHECKLIST_PHASES.map((key) => ({ key, label: CHECKLIST_PHASE_LABELS[key] }));

/** HTTP 408 Request Timeout status code. */
export const HTTP_STATUS_REQUEST_TIMEOUT = 408;

/** HTTP 504 Gateway Timeout status code. */
export const HTTP_STATUS_GATEWAY_TIMEOUT = 504;

/** Number of milliseconds in one second. */
export const MS_PER_SECOND = 1000;

/** Maximum automatic revision rounds in the agent trio loop. */
export const MAX_REVISIONS = 2;

/** Client-side fetch timeout per agent API call in milliseconds. */
export const AGENT_FETCH_TIMEOUT_MS = 58_000;

/** Maximum silent client-side retries on gateway or AbortError timeouts. */
export const MAX_TIMEOUT_RETRIES = 1;

/** Serverless endpoint path for TrioPlan agent invocations. */
export const AGENT_API_ENDPOINT = '/api/agent';

/** LocalStorage key under which verified TrioPlan runs are persisted. */
export const STORAGE_KEY = 'trioplan.savedPlans.v1';

/** Maximum number of saved runs retained in localStorage. */
export const MAX_SAVED_PLANS = 10;

/** RFC 5545 maximum line length in UTF-8 octets before folding. */
export const ICS_MAX_LINE_OCTETS = 75;

/** Maximum length for UID slot slugs in exported .ics files. */
export const ICS_SLUG_MAX_LENGTH = 32;

/** Maximum length for event slugs in downloaded export filenames. */
export const EXPORT_SLUG_MAX_LENGTH = 40;

/** Delay in milliseconds before revoking temporary Blob object URLs after download. */
export const BLOB_REVOKE_DELAY_MS = 1000;

/** Default number of recent revision changes shown before expanding the full list. */
export const MAX_VISIBLE_CHANGES_DEFAULT = 5;

/** Upper bound for a "good" (low-risk) Devil's Advocate risk score. */
export const RISK_SCORE_GOOD_THRESHOLD = 40;

/** Increment step used for inline budget item cost number inputs. */
export const BUDGET_COST_INPUT_STEP = 100;
