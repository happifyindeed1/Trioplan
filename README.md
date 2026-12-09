# TrioPlan — The Agent Trio AI Event Planner

[Live Demo](https://trioplan.vercel.app/)

![TrioPlan Demo](./image.png)

Single-shot AI event planners routinely hallucinate numbers, blow past the user's budget, create overlapping schedules, and omit critical operational steps. **TrioPlan** solves this by replacing a single prompt with an adversarial 3-agent pipeline backed by deterministic code validation:

**Mastermind → Workhorse → Deterministic Math/Clash Validator → Devil's Advocate**

Every candidate plan is checked by pure TypeScript math and interval validators alongside a skeptical Devil's Advocate producer, then automatically repaired in a bounded revision loop before reaching the user.

---

## Architecture

```mermaid
flowchart TD
  U["User Event Brief & Chaos Controls"] --> O["Client Orchestrator (src/agents/orchestrator.ts)"]
  O -->|"1. mastermind / 2. workhorse / 4. devils_advocate / 5. revise"| P["POST /api/agent Serverless Proxy (api/agent.ts)"]
  P --> V["Payload Limit, Action, Input & Chaos Sanitization (api/agent.ts)"]
  V -->|"x-goog-api-key header + JSON mode"| M1["Primary Model (GEMINI_MODEL, default gemini-3.8-flash)"]
  M1 -->|"HTTP 429 or 503 + 500ms backoff"| M2["Fallback Hop 1 (gemini-4-hydrogen)"]
  M2 -->|"HTTP 429 or 503 + 500ms backoff"| M3["Fallback Hop 2 (gemini-3.5-flash-lite)"]
  M1 -->|"200 OK JSON"| O
  M2 -->|"200 OK JSON"| O
  M3 -->|"200 OK JSON"| O
  O -->|"3. Pure TypeScript Audit"| DV["Deterministic Math & Clash Validator (src/validators/planValidator.ts)"]
  DV -->|"DeterministicIssue[]"| DA["Devil's Advocate Audit"]
  DA -->|"Rejected or Critical Deterministic Issue (max 2 revisions)"| REV["Workhorse Revision Mode"]
  REV --> DV
  DA -->|"Approved and Zero Critical Issues, or Cap Reached"| UI["Glass-Box War Room, Diff Panel & Plan Workspace"]
  U -->|"Chaos Mode Scenario"| REV
```

### How the Pipeline Works

1. **Mastermind (`mastermind`)** decomposes the sanitized `EventInput` into a strategic framing summary, risk notes, percentage `budgetGuidelines` summing to 100%, and concrete tasks across schedule, budget, and checklist areas.
2. **Workhorse (`workhorse`)** executes Mastermind's blueprint into a structured `EventPlan` containing 24-hour `HH:MM` schedule blocks, itemized `budgetSplit` rows, and a 3-phase checklist (`pre-event`, `day-of`, `post-event`).
3. **Deterministic Math & Clash Validator (`validatePlan`)** runs locally in TypeScript to verify zero non-positive/NaN costs, total allocated cost `<= input.budget`, budget utilization `>= 70%`, valid `HH:MM` times with `endTime > startTime`, zero schedule overlaps, break/buffer coverage for stretches over 180 minutes, and full 3-phase checklist coverage.
4. **Devil's Advocate (`devils_advocate`)** receives both the candidate `EventPlan` and the `DeterministicIssue[]` report, audits for real-world operational flaws (missing AV checks, unrealistic per-guest catering, missing rain/power backups, turnaround bottlenecks), and outputs a `riskScore` (0–100) and `approved` verdict.
5. **Bounded Revision Loop (`revise`)** triggers automatically whenever Devil's Advocate rejects the plan **or** the deterministic validator detects any `critical` issue, capped strictly at `MAX_REVISIONS = 2`.

---

## Feature Highlights

- **Glass-Box War Room:** Live streaming pipeline stepper (`Mastermind`, `Workhorse`, `Math & Clash Validator`, `Devil's Advocate`) with an `aria-live="polite"` timestamped activity log.
- **Caught by Devil's Advocate Before/After Diff:** Displays risk score, revisions used, Draft 1 flaws caught, itemized `changesMade`, and a side-by-side Draft 1 vs. Final Verified Plan diff highlight.
- **Deterministic Budget & Schedule Audit:** Pure TypeScript checks guarantee math and timeline integrity independently of LLM self-reporting.
- **Visual Budget Bar & Live Re-Audit:** The Budget Split tab renders an accessible horizontal category breakdown bar and lets you edit any item's `estimatedCost` inline—automatically re-running `computePlanMetrics` and `validatePlan` and surfacing an overflow banner with a one-click **"Ask Devil's Advocate to Fix"** button.
- **Chaos Mode Stress-Testing:** Inject one-click disruptions (`Cut Budget by 20%`, `+30% Extra Guests`, `Chief Guest Delayed 45m`) or custom scenarios to adapt and re-audit the verified plan live.
- **Export & Local Persistence:** Export verified plans as Markdown (`.md`), full JSON (`.json`), RFC 5545 Calendar (`.ics`), or print-ready PDF (`window.print()`), with up to 10 latest runs persisted in `localStorage` including interactive checklist state.
- **WCAG AA Accessibility:** Skip link, semantic landmarks (`header`, `main`, `footer`), `<label htmlFor>` + `aria-describedby` on all inputs, keyboard-navigable WAI-ARIA tabs (`ArrowLeft`, `ArrowRight`, `Home`, `End`), reduced-motion support, and visible focus rings.
- **Resilient Free-Tier Model Fallback:** Automatically retries HTTP `429`/`503` responses with a 500ms backoff across `[primaryModel, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']` (deduplicated, max 2 fallback hops, 28s per attempt, 55s total timeout budget within Vercel's 60s limit).

---

## Local Setup

### Prerequisites

- Node.js 20+ and npm
- A Google AI Studio Gemini API key

### Installation & Configuration

1. Clone the repository and install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and set your key:
   ```bash
   cp .env.example .env.local
   ```
3. Configure `.env.local`:
   ```env
   GEMINI_API_KEY=your_google_ai_studio_key
   GEMINI_MODEL=gemini-3.8-flash
   ```
   > **Security note:** `GEMINI_API_KEY` is strictly server-side (no `VITE_` prefix) and is sent only via the `x-goog-api-key` header from `/api/agent`.

### Run Locally

```bash
npm run dev
```

Vite serves the React frontend and mounts `/api/agent` locally via the `trioplan-local-agent-api` middleware in `vite.config.ts`.

---

## Verification & Tests

Run strict TypeScript checking, ESLint (`--max-warnings 0`), the Vitest unit & UI/a11y test suite (83 tests across 9 files), and the production build:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

Test suites in `src/tests/`:
- `inputValidator.test.ts` — Input bounds, calendar date validation, currency defaults, and HTML bracket sanitization.
- `planValidator.test.ts` — Deterministic budget overflow/underutilization, schedule overlaps, 180-minute buffer checks, checklist phase coverage, and plan metrics.
- `edgeCases.test.ts` — Exact budget equality, 1-unit overflow, negative/NaN costs, back-to-back sessions, `.ics` character escaping, and corrupted `localStorage` recovery.
- `orchestrator.test.ts` — Bounded revision loop (`MAX_REVISIONS = 2`), deterministic critical override gate, Chaos Mode, and error propagation.
- `agentHandler.test.ts` — Method/size guards, missing key safety, `x-goog-api-key` header enforcement, secret redaction, 503/429 fallback retries, and server-side `chaosScenario` sanitization.
- `agentApi.test.ts` — `handleAgentRequest` resilience across 405/400/413 guards, 503/429 model fallback, `AbortError` timeouts, malformed JSON responses, XML prompt delimiters, and error sanitization.
- `apiAgent.test.ts` — Vercel Node request/stream parsing, zero relative runtime imports check, `maxDuration = 60` config, and timeout fallback.
- `exportAndStorage.test.ts` — Markdown/JSON export formatting and `localStorage` persistence/quota handling.
- `uiAndIcs.test.tsx` — RFC 5545 `.ics` calendar generation, semantic landmarks & skip link, War Room `aria-live`/`aria-busy`/`aria-expanded`, budget `<table>` caption/headers, keyboard tab navigation, category breakdown bar, and live inline budget re-auditing.

---

## Project Structure

- `api/agent.ts` — Self-contained Vercel Serverless Function (`maxDuration = 60`, zero relative runtime imports).
- `server/agentHandler.ts` — Re-exports `api/agent.ts` handlers for the Vite dev middleware.
- `src/constants/config.ts` — Centralized `UPPER_SNAKE_CASE` validation bounds, timeouts, storage, export, and UI constants.
- `src/components/PlanWorkspace.tsx` — Plan workspace coordinator delegating to `src/components/workspace/` (`ExportActions.tsx`, `ScheduleTab.tsx`, `BudgetTab.tsx`, `ChecklistTab.tsx`, `budgetHelpers.ts`).
- `src/agents/orchestrator.ts` — Client-side 3-agent loop and Chaos Mode runner.
- `src/validators/` & `src/utils/` — Pure deterministic validators, `.ics`/Markdown/JSON exporters, and `localStorage` persistence.

---

## Vercel Deployment

`vercel.json` configures a 60-second max duration for `api/agent.ts` and sets security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`).

1. Push the repository to GitHub/GitLab/Bitbucket or deploy directly with the Vercel CLI:
   ```bash
   npx vercel
   ```
2. In your Vercel project dashboard (**Settings → Environment Variables**), add:
   - `GEMINI_API_KEY` = your Google AI Studio API key
   - `GEMINI_MODEL` = `gemini-3.8-flash` (optional; defaults to `gemini-3.8-flash`)
3. Deploy to production:
   ```bash
   npx vercel --prod
   ```

---

> **Note:** Below is the Attempt 1 historical build prompt log (see [`PROMPTS.md`](./PROMPTS.md) for current production prompts; current code uses `api/agent.ts` and `maxDuration = 60`).

<details>
<summary>Historical Prompt Log (Prompts Used)</summary>

   PROMPTS USED 
   Build Phase 1 (Core Engine, Serverless API, Deterministic Validator, Security & Unit Tests) for "TrioPlan", an AI Event Planner web app implementing a 3-agent team (Mastermind, Workhorse, Devil's Advocate).

CONSTRAINTS & ARCHITECTURE
- Stack: Vite + React + TypeScript (strict: true) + Tailwind CSS + Vitest. Keep dependencies minimal; use native `fetch` (do NOT install heavy LLM SDKs).
- Do NOT build the full frontend UI yet—keep `src/App.tsx` as a minimal compiling placeholder so Phase 2 can build the complete UI cleanly.
- Security: NEVER expose `GEMINI_API_KEY` to client code or prefix it with `VITE_`. All Gemini calls must run server-side through `POST /api/agent`.
- Dual runtime support: Put core server request logic in `server/agentHandler.ts`. Wire it into BOTH:
  1) `api/agent.ts` (Vercel serverless function)
  2) A custom Vite dev-server middleware in `vite.config.ts` that loads `.env.local` and handles `POST /api/agent` locally so `npm run dev` works without needing `vercel dev`.

REQUIRED FILES & SPECIFICATIONS

1. Config & Security Files
- `.env.example`: `GEMINI_API_KEY=your_google_ai_studio_key` and `GEMINI_MODEL=gemini-2.5-flash`. Ensure `.env.local` and `.env` are in `.gitignore`.
- `vercel.json`: Set `maxDuration: 30` for `api/agent.ts`, plus security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`).
- `package.json`: Include scripts `dev`, `build`, `preview`, `test` (`vitest run`), `typecheck` (`tsc --noEmit`).

2. Strict Types (`src/types/planner.ts`)
Define clean interfaces for:
- `Currency`: `'INR' | 'USD' | 'EUR' | 'GBP'`
- `EventInput`: `{ eventType: string; date: string; budget: number; guests: number; currency: Currency; notes?: string }`
- `MastermindOutput`: `{ eventSummary: string; strategyNotes: string; budgetGuidelines: { category: string; targetPercent: number }[]; tasks: { id: string; area: 'schedule' | 'budget' | 'checklist'; instruction: string }[] }`
- `ScheduleItem`: `{ id: string; startTime: string; endTime: string; title: string; owner: string; location: string; notes: string }` (`startTime`/`endTime` strictly 24h `HH:MM`)
- `BudgetItem`: `{ id: string; category: string; item: string; estimatedCost: number; priority: 'essential' | 'flexible'; rationale: string }`
- `ChecklistItem`: `{ id: string; task: string; phase: 'pre-event' | 'day-of' | 'post-event'; owner: string; dueOffset: string; completed: boolean }`
- `EventPlan`: `{ schedule: ScheduleItem[]; budgetSplit: BudgetItem[]; checklist: ChecklistItem[]; summary: string }`
- `DeterministicIssue`: `{ id: string; severity: 'critical' | 'warning'; category: 'budget' | 'schedule' | 'checklist'; message: string; fixHint: string }`
- `DevilsAdvocateReport`: `{ approved: boolean; riskScore: number; verdict: string; issuesFound: { severity: 'critical' | 'warning'; category: 'budget' | 'schedule' | 'checklist' | 'logistics'; issue: string; requiredFix: string }[]; strengths: string[] }`
- `WarRoomLog`: `{ id: string; timestamp: string; agent: 'Mastermind' | 'Workhorse' | 'Validator' | 'DevilsAdvocate'; stage: string; status: 'running' | 'passed' | 'rejected' | 'fixed'; summary: string; payload?: unknown }`
- `AgentRunResult`: `{ input: EventInput; mastermind: MastermindOutput; draft1: EventPlan; audit1: DevilsAdvocateReport; deterministicIssuesDraft1: DeterministicIssue[]; finalPlan: EventPlan; finalAudit: DevilsAdvocateReport; deterministicIssuesFinal: DeterministicIssue[]; revisionsUsed: number; logs: WarRoomLog[]; changesMade: string[] }`

3. Input Sanitizer & Validator (`src/validators/inputValidator.ts`)
Pure function `validateEventInput(raw: unknown)` returning `{ valid: true; data: EventInput } | { valid: false; errors: Record<string, string> }`:
- Trim strings, strip HTML angle brackets `< >` to prevent XSS payloads.
- `eventType`: required, 3–120 chars.
- `date`: required, valid `YYYY-MM-DD` date string (must be a real calendar date).
- `budget`: finite number, `>= 100` and `<= 100_000_000`.
- `guests`: integer, `>= 1` and `<= 50_000`.
- `currency`: one of `INR`, `USD`, `EUR`, `GBP` (default `INR`).
- `notes`: optional string, max 300 chars.

4. Deterministic Audit Engine (`src/validators/planValidator.ts`)
Pure functions with zero side effects:
- `parseTimeToMinutes(hhmm: string): number | null` (validates `00:00`–`23:59`).
- `validatePlan(plan: EventPlan, input: EventInput): DeterministicIssue[]` checking:
  1) `budget_overflow` (`critical`): `sum(budgetSplit.estimatedCost) > input.budget`.
  2) `invalid_cost` (`critical`): any item with `estimatedCost <= 0` or `NaN`.
  3) `budget_underutilized` (`warning`): total allocated `< 70%` of `input.budget`.
  4) `invalid_time_format` (`critical`): malformed `HH:MM` or `endTime <= startTime`.
  5) `schedule_overlap` (`critical`): any two schedule items overlapping after sorting by `startTime`.
  6) `long_block_no_buffer` (`warning`): continuous schedule > 180 mins with no break/buffer item.
  7) `checklist_coverage` (`critical` if empty, `warning` if missing any of `pre-event`, `day-of`, or `post-event` phases).
- `computePlanMetrics(plan: EventPlan, input: EventInput)`: returns `{ totalAllocated, remainingBudget, utilizationPercent, costPerGuest, totalDurationMinutes, scheduleCount, checklistCount }`.

5. Agent Prompts (`src/agents/prompts.ts`)
Export structured, unambiguous system prompts and expected JSON output contracts for 4 actions:
- `mastermind`: Breaks event planning into structured sub-tasks and percentage budget guidelines tailored to `eventType`, `guests`, `budget`, `currency`, and `date`.
- `workhorse`: Executes Mastermind's tasks to produce a complete, realistic `EventPlan` (at least 6 schedule blocks with 24h `HH:MM` times, 6 itemized budget rows summing strictly <= budget, 9 checklist tasks across all 3 phases).
- `devils_advocate`: Acts as a ruthless veteran event producer. Receives `EventInput`, `EventPlan`, and `DeterministicIssue[]`. Must cite every deterministic issue plus uncover real-world flaws (missing AV/mic check, unrealistic catering per guest, missing buffer/rain/backup plans, tight turnaround). Sets `approved: false` if ANY critical deterministic issue or major logistical flaw exists.
- `revise`: Workhorse revision mode. Takes `EventInput`, previous `EventPlan`, `DeterministicIssue[]`, `DevilsAdvocateReport`, and optional `chaosScenario` string. Outputs `{ plan: EventPlan, changesMade: string[] }` fixing EVERY flagged issue while keeping total budget <= `input.budget` and zero schedule overlaps.

6. Server-Side Gemini Handler (`server/agentHandler.ts` & `api/agent.ts`)
- Accepts `POST` JSON body `{ action: 'mastermind' | 'workhorse' | 'devils_advocate' | 'revise', input: EventInput, payload?: Record<string, unknown> }`.
- Validates request method (`POST` only), body size (< 100KB), action enum, and `input` via `validateEventInput`.
- Calls Gemini REST API (`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`) using `process.env.GEMINI_API_KEY` via header `x-goog-api-key` (never in URL query string for security), `generationConfig: { responseMimeType: "application/json", temperature: 0.4 }`, and a 25-second `AbortController` timeout.
- Safely parses JSON (stripping accidental code fences), returns HTTP 200 `{ ok: true, data }` or sanitized error `{ ok: false, error }` (never leak API keys or raw stack traces).

7. Client Agent Orchestrator (`src/agents/orchestrator.ts`)
- Export `runAgentTrio(input: EventInput, onLog?: (log: WarRoomLog) => void, fetcher?: typeof fetch): Promise<AgentRunResult>`:
  1) Validates input.
  2) Calls `mastermind` -> logs Mastermind plan.
  3) Calls `workhorse` -> produces `draft1` -> logs Draft 1.
  4) Runs `validatePlan(draft1, input)` -> logs deterministic audit findings.
  5) Calls `devils_advocate` with `draft1` + deterministic issues -> logs `audit1`.
  6) Revision loop (capped at `MAX_REVISIONS = 2`): while `!currentAudit.approved || currentDeterministicIssues.some(i => i.severity === 'critical')`, calls `revise` -> re-runs `validatePlan` -> calls `devils_advocate` for verification -> records `changesMade`.
  7) Returns complete `AgentRunResult` containing both `draft1` and `finalPlan` so the UI can render a Before/After Diff.
- Export `runChaosMode(input: EventInput, currentPlan: EventPlan, chaosScenario: string, onLog?: (log: WarRoomLog) => void, fetcher?: typeof fetch)` that runs `revise` with the chaos constraint, validates deterministically, and gets a fresh `devils_advocate` sign-off.

8. Comprehensive Vitest Suite (`src/tests/`)
Write clean, fast tests with zero live network calls:
- `inputValidator.test.ts`: valid input, XSS sanitization, negative budget, 0 guests, invalid date (e.g. `2026-02-30`), oversized strings.
- `planValidator.test.ts`: exact budget pass, budget overflow detection, schedule overlap detection, invalid time order (`14:00` to `13:00`), missing checklist phase, metrics calculation.
- `orchestrator.test.ts`: mock `fetch` verifying (a) happy path reject-then-revise-then-approve loop produces `draft1` != `finalPlan` and `revisionsUsed === 1`, (b) loop strictly caps at `MAX_REVISIONS = 2` even if Devil's Advocate keeps rejecting, (c) `runChaosMode` updates plan and returns `changesMade`, (d) clean error propagation on API failure.

VERIFICATION BEFORE FINISHING
Run `npm install`, `npm run typecheck`, `npm test`, and `npm run build`. Fix every TypeScript, test, or build error until all commands exit with code 0. Summarize the created files and test pass count concisely.

Build Phase 2 (Complete Frontend UI, Glass-Box War Room, Before/After Diff, Chaos Mode, Export, Persistence & Full Accessibility) for "TrioPlan", wiring directly into the Phase 1 engine (`src/agents/orchestrator.ts`, `src/validators/inputValidator.ts`, `src/validators/planValidator.ts`, `src/types/planner.ts`).

DESIGN & ACCESSIBILITY STANDARDS
- Aesthetic: Clean, minimalist two-color palette—crisp white/off-white surfaces (`#FFFFFF` / `#F8FAFC`), dark charcoal text (`#0F172A`), and a single calm teal accent (`#0F766E` / `#14B8A6`) with subtle borders and generous whitespace. No cluttered gradients or neon themes.
- Strict WCAG AA Accessibility (for automated AI grading):
  - Skip-to-main-content link (`<a href="#main-content">`).
  - Semantic landmarks: `<header>`, `<main id="main-content">`, `<section>`, `<footer>`.
  - Every input must have an explicit `<label htmlFor>`, `aria-invalid`, and `aria-describedby` linked to inline error text.
  - Live Agent War Room container must use `role="log"` and `aria-live="polite"`.
  - Plan workspace tabs must implement proper WAI-ARIA (`role="tablist"`, `role="tab"`, `aria-selected`, `aria-controls`, `role="tabpanel"`, plus Left/Right arrow-key navigation).
  - All interactive controls must be native `<button>`/`<a>`/`<input>` with clear `focus-visible:ring-2` styles.

REQUIRED COMPONENTS & FEATURES

1. Header & Saved Plans History (`src/components/Header.tsx`, `src/utils/storage.ts`)
- Minimalist header with "TrioPlan" wordmark + calm teal geometric SVG icon (3 interlocking nodes representing the 3 agents), tagline ("Mastermind · Workhorse · Devil's Advocate"), and a "Saved Plans (N)" toggle button.
- `src/utils/storage.ts`: Safe `localStorage` wrapper (handles quota/JSON errors gracefully) to save, load, update checklist toggles, and delete past `AgentRunResult` entries (keep latest 10).

2. Event Brief Form (`src/components/EventForm.tsx`)
- 4 core inputs required by the prompt:
  1) Event Type (text input + 3 one-click quick-fill preset buttons: "College Tech Fest", "AI Hands-on Workshop", "25th Birthday Dinner" that auto-populate realistic defaults for instant demoing).
  2) Date (`type="date"`).
  3) Budget (number input paired with Currency `<select>`: INR, USD, EUR, GBP).
  4) Number of Guests (number input).
  5) Optional Notes (short textarea for venue/theme/dietary constraints).
- Validate client-side using `validateEventInput` before submitting; show clear field-level errors and disable submit while agents are running.

3. Live Glass-Box War Room (`src/components/WarRoom.tsx`)
- Horizontal 4-node progress stepper: `1. Mastermind` -> `2. Workhorse` -> `3. Math & Clash Validator` -> `4. Devil's Advocate` (shows active spinner, passed checkmark, or rejected/revising badge).
- Live collapsible log stream (`aria-live="polite"`) displaying each `WarRoomLog` entry in real time as `runAgentTrio` executes, with agent badge, status pill, and concise summary.

4. "Caught by Devil's Advocate" Audit & Before/After Diff (`src/components/AuditDiffPanel.tsx`)
- Summary card showing: Risk Score (`finalAudit.riskScore`/100), Approval badge, Revisions Used (`revisionsUsed`), and exact count of issues caught in Draft 1 vs remaining in Final Plan.
- Bullet list of `changesMade` + expandable "Draft 1 Flaws Caught" list (combining `deterministicIssuesDraft1` and `audit1.issuesFound`).
- Clean toggle button: **"View Final Verified Plan"** vs **"Compare with Draft 1"** so judges can visibly inspect what Devil's Advocate forced Workhorse to fix.

5. Verified Plan Workspace (`src/components/PlanWorkspace.tsx`)
- Top KPI strip computed via `computePlanMetrics`: Total Allocated vs Budget, Remaining Budget, Cost per Guest, Utilization % progress bar.
- 3 WAI-ARIA tabs:
  - **Schedule:** Clean vertical timeline showing `startTime – endTime`, title, owner, location, and notes.
  - **Budget Split:** Responsive table showing Category, Item, Priority badge (`essential`/`flexible`), Rationale, and formatted Cost, with a bold total footer row.
  - **Checklist:** Grouped by `pre-event`, `day-of`, `post-event` with working checkboxes (`completed` toggles persist to `localStorage`) and a live completion counter/progress bar.
- Action bar with: **Export Markdown (.md)**, **Export JSON (.json)** (`src/utils/exportPlan.ts`), and **Print / Save PDF** (`window.print()` with clean `@media print` CSS hiding forms/buttons).

6. Chaos Mode — Stress-Test Bar (`src/components/ChaosBar.tsx`)
- Appears once a plan is generated.
- 3 one-click stress-test buttons:
  - "Cut Budget by 20%"
  - "+30% Extra Guests"
  - "Chief Guest Delayed 45m"
- Plus a compact custom scenario input + "Stress-Test" button.
- Clicking any option calls `runChaosMode`, streams live updates to the War Room, updates the active plan (and adjusted budget/guests if applicable), and saves to `localStorage`.

7. App Shell (`src/App.tsx`)
- Clean 2-column responsive desktop layout (left sticky column: EventForm + ChaosBar; right column: WarRoom + AuditDiffPanel + PlanWorkspace) that stacks cleanly on mobile.
- Graceful error banner with Retry button if `/api/agent` fails (e.g., missing API key or network error).

VERIFICATION BEFORE FINISHING
- Add a lightweight unit test file `src/tests/exportAndStorage.test.ts` testing Markdown export formatting and `localStorage` save/load logic.
- Run `npm run typecheck`, `npm test`, and `npm run build`. Fix every error or warning until all commands exit with code 0. Summarize the UI components created and test pass count concisely.

Execute Phase 3 (Resilient Model Fallback, AI Code Grader Audit, and Judge-Ready Documentation) for "TrioPlan".

1. Resilient 503/429 Retry & Model Fallback (`server/agentHandler.ts`)
- Update `server/agentHandler.ts` so if the primary model (from `process.env.GEMINI_MODEL`, default `gemini-3.8-flash`) returns HTTP `429` or `503` (high demand / rate limit), it automatically retries with a short backoff (500ms) and falls back cleanly through this free-tier chain: `[primaryModel, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']` (deduplicated).
- Keep the total per-request timeout safely within Vercel's 30s limit (e.g., 12s per attempt, max 2 fallback hops).
- Add a unit test in `src/tests/agentHandler.test.ts` verifying that a mocked `503` on the primary model automatically succeeds via the fallback model.
- Update `.env.example` default `GEMINI_MODEL=gemini-3.8-flash`.

2. Automated AI Code Grader Audit (Fix Any Gaps Found)
Review the entire codebase against these 6 parameters and fix any issues directly:
- **Security:** Confirm zero `VITE_` API keys, `x-goog-api-key` header only, input sanitization active, no `dangerouslySetInnerHTML`, and `vercel.json` security headers present.
- **Accessibility:** Confirm skip link, semantic landmarks, `<label htmlFor>` + `aria-describedby` on all inputs, `aria-live="polite"` on War Room logs, keyboard-navigable WAI-ARIA tabs, and visible focus rings.
- **Code Quality & Efficiency:** Remove any unused imports/variables, ensure strict TypeScript passes with zero `any` leaks, and keep the bundle lean.
- **Testing:** Ensure every test file passes cleanly under `npm test`.

3. Judge-Ready `README.md` (10 pts Presentation)
Write a crisp, scannable `README.md` containing:
- Project title ("TrioPlan — The Agent Trio AI Event Planner"), live demo placeholder link (`[Live Demo](YOUR_VERCEL_URL)`), and screenshot placeholder (`![TrioPlan Demo](./docs/screenshot.png)`).
- Clear overview of how TrioPlan solves the problem statement using **Mastermind → Workhorse → Deterministic Math/Clash Validator → Devil's Advocate**.
- Clean **Mermaid architecture diagram** showing the client, `/api/agent` serverless proxy, model fallback chain, and the capped revision loop.
- Feature highlights: Glass-Box War Room, Caught by Devil's Advocate Before/After Diff, Deterministic Budget & Schedule Audit, Chaos Mode Stress-Testing, Export (MD/JSON/PDF), and WCAG AA Accessibility.
- Exact local setup, environment variables, `npm test` instructions, and Vercel deployment steps.

4. Judge-Ready `PROMPTS.md` (15 pts Prompt Clarity)
Create `PROMPTS.md` in the repo root documenting:
- **Part 1 — Agent System Prompts & JSON Contracts:** Extract and present the exact structured prompts for Mastermind, Workhorse, Devil's Advocate, and Revision/Chaos Mode from `src/agents/prompts.ts`, explaining *why* each prompt is structured to prevent hallucinations, budget overflows, and schedule clashes.
- **Part 2 — Engineering & Vibecoding Prompts:** Document the 3-phase structured prompt workflow used to architect, build, test, and audit TrioPlan (Phase 1: Core Engine & Validators, Phase 2: Accessible War Room UI & Chaos Mode, Phase 3: 503 Fallback Resilience & Grader Audit).

VERIFICATION BEFORE FINISHING
Run `npm run typecheck`, `npm test`, and `npm run build`. Fix any errors until all 3 commands exit with code 0. Report the final test count and list any audit fixes made.

Execute Phase 4 (High-Impact Polish, Calendar Export, Live Budget Re-Audit & UI Accessibility Tests) on the `polish` branch of "TrioPlan". Keep the minimalist white + calm teal design system intact and do not break any existing Phase 1–3 tests or API contracts.

1. One-Click Calendar Export (.ics) (`src/utils/exportIcs.ts`)
- Write a pure function `generateIcsContent(plan: EventPlan, input: EventInput): string` that converts `plan.schedule` + `input.date` into a valid RFC 5545 `.ics` file (with `VCALENDAR`, `VEVENT`, `DTSTART`, `DTEND`, `SUMMARY`, `LOCATION`, `DESCRIPTION`).
- Add a **"Download Calendar (.ics)"** button next to Export Markdown / Export JSON / Print in `PlanWorkspace.tsx`.

2. Visual Budget Bar & Live Re-Audit (`src/components/PlanWorkspace.tsx`)
- Add a clean, lightweight horizontal category breakdown bar (pure HTML/Tailwind + accessible `aria-label`, no heavy chart library) at the top of the Budget tab showing each category's share of total spend.
- Allow users to edit any `estimatedCost` inline in the Budget table (with proper `<label className="sr-only">` accessibility).
- Automatically re-run `computePlanMetrics` and `validatePlan` on every edit: if the user's edit causes a budget overflow, display a live warning banner with a **"Ask Devil's Advocate to Fix"** button that triggers `runChaosMode` with the exact overflow constraint.

3. Stage-1 AI Grader Boost: UI/A11y Tests & Lint
- Add ESLint with TypeScript + React Hooks rules (`npm run lint`) and fix all lint warnings across `src/`, `server/`, and `api/`.
- Install `@testing-library/react` and `jsdom` (if not present) and add `src/tests/uiAndIcs.test.tsx` covering:
  - `.ics` generator outputs valid `BEGIN:VCALENDAR` / `BEGIN:VEVENT` blocks with proper timestamps.
  - `App` renders semantic landmarks (`<header>`, `<main>`, skip link), quick-fill preset buttons populate the form, and invalid input shows accessible `aria-invalid` / error messages.
  - `PlanWorkspace` keyboard arrow navigation works across the Schedule / Budget / Checklist tabs.
- Update `README.md` to briefly mention `.ics` calendar export, inline budget re-auditing, and the updated test count.

VERIFICATION BEFORE FINISHING
Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build`. Fix every error or warning until all 4 commands exit with code 0. Summarize the additions and final test count concisely.

Make 3 targeted UX & prompt calibration fixes to TrioPlan (do not break existing tests):

1. Pass `chaosScenario` to Devil's Advocate (`src/agents/prompts.ts`, `server/agentHandler.ts`, `src/agents/orchestrator.ts`)
- When `runChaosMode` calls `devils_advocate`, pass the `chaosScenario` string in the payload so Devil's Advocate knows the constraint was intentionally injected by the user. Instruct it to judge whether the plan realistically *mitigates* that constraint rather than penalizing the plan for the constraint existing.

2. Calibrate Approval Threshold on Verification Rounds (`src/agents/prompts.ts`)
- Update the `devils_advocate` prompt so that:
  - On Draft 1, it remains strict and flags genuine flaws.
  - On Verification/Post-Revision rounds (pass a `round` or `isVerification: true` flag), if there are ZERO `critical` deterministic issues and the major Draft 1 flaws have been addressed, it MUST set `approved: true`, lower `riskScore` into the `10–35` range, and downgrade minor trade-offs to `warning` instead of rejecting endlessly.

3. Collapsible Changes List (`src/components/AuditDiffPanel.tsx`)
- Show the latest 5 items in "Changes made" by default, with a clean accessible button ("Show all N changes" / "Show fewer") when there are more than 5.

Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` and ensure all 4 exit with code 0.

Fix the Vercel production crash `Error [ERR_MODULE_NOT_FOUND]` in `/api/agent`:

1. Make `api/agent.ts` 100% self-contained at runtime with ZERO relative runtime imports (no `import ... from '../server/...'` or `../src/...` that emit runtime JS imports).
   - Move/consolidate the server-side agent handler logic, prompt builders, and Gemini 503/429 fallback logic into `api/agent.ts` (using only native Node/Web APIs like `fetch` and `process.env`, plus `import type` only if needed for TypeScript types so zero relative imports remain after compilation).
   - Export `handleAgentRequest` from `api/agent.ts` alongside the default Vercel `(req, res)` handler, and wrap the default handler in a top-level `try/catch` that always returns valid JSON on error.
2. Update `server/agentHandler.ts` (and Vite dev middleware if needed) to re-export/delegate to `api/agent.ts` so local `npm run dev` and all existing Vitest unit/UI tests continue passing without changing test imports.
3. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` and ensure all 4 pass with exit code 0.

Fix the live Vercel timeout on `revision-1` in TrioPlan:

1. Configure Vercel function duration (`vercel.json`)
- Create (or update) `vercel.json` at the repo root with:
  {
    "functions": {
      "api/agent.ts": {
        "maxDuration": 60
      }
    }
  }
- Also export `export const maxDuration = 60;` from `api/agent.ts`.

2. Tune timeouts & keep revision fast (`api/agent.ts` and `src/agents/orchestrator.ts`)
- In `api/agent.ts`: set per-model attempt timeout to 25000ms (25s) so if the primary model stalls, it cleanly falls back to the next model within the 60s Vercel window instead of timing out the whole request. Keep `maxOutputTokens` reasonable (e.g., 4096) and instruct `workhorse` on revision rounds to keep descriptions concise so responses finish in <10s.
- In `src/agents/orchestrator.ts`: ensure any client-side fetch timeout is at least 55000ms (55s), and add 1 automatic silent retry if an agent call returns a timeout/504 error before failing the run.

3. Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` and ensure all 4 pass with exit code 0.

Perform a surgical, zero-regression Code Quality, Testing, Accessibility, and Security polish pass on "TrioPlan". Preserve all existing UI behavior, Efficiency, and Problem Statement Alignment.

HARD DEPLOYMENT GUARDRAILS:
1. `api/agent.ts` MUST stay 100% self-contained at runtime with ZERO relative runtime imports (no `import ... from '../...'`; `import type` only if stripped at compile time). NEVER move prompts back into `src/` and import them from `api/agent.ts`.
2. Keep `maxDuration = 60` in both `api/agent.ts` and `vercel.json`.
3. Do NOT change existing domain interface mutability (`readonly`) or break existing tests.

1. Code Quality (Highest Priority)
- Split `src/components/PlanWorkspace.tsx` into small, clean sub-components under `src/components/workspace/` (`ScheduleTab.tsx`, `BudgetTab.tsx`, `ChecklistTab.tsx`, `ExportActions.tsx`), keeping each file under ~150 lines.
- Refactor `api/agent.ts` internally into small, focused helper functions (<35 lines each): `validateRequestMethod`, `parseAndValidatePayload`, `buildAgentPrompts`, `requestGeminiModel`, `callGeminiWithFallback`, `extractJsonPayload`, and `sendJsonResponse`.
- Delete genuinely dead/unused duplicate code (e.g., if `src/agents/prompts.ts` is no longer used at runtime, remove unused duplicates cleanly instead of importing across `api/` and `src/`).
- Extract hardcoded magic numbers (timeouts, retries, max tokens, character/guest limits) into named `UPPER_SNAKE_CASE` constants.
- Eliminate any `any` types, unused variables, or commented-out code; add concise JSDoc comments to exported functions, components, and interfaces.
- Enforce `@typescript-eslint/no-explicit-any: "error"` in ESLint and fix all warnings.

2. Testing
- Add `src/tests/agentApi.test.ts` testing `handleAgentRequest` with mocked `fetch`:
  - Rejects non-POST (405) and malformed/oversized payloads (400).
  - Falls back to the next Gemini model on 503 or 429.
  - Handles timeouts (`AbortError`) and invalid model JSON gracefully.
- Add edge-case unit tests covering exact budget equality, 1-unit overflow, back-to-back sessions, `.ics` special-character escaping, and corrupted `localStorage` recovery.
- Verify inline budget overflow alert + "Ask Devil's Advocate to Fix" button in `src/tests/uiAndIcs.test.tsx`.

3. Accessibility (WCAG 2.1 AA)
- Add `aria-live="polite"` and `aria-busy` on the Agent War Room status container, and `role="alert"` on error and budget-overflow banners.
- Ensure every `<table>` has `<caption className="sr-only">` and `<th scope="col">`.
- Ensure visible `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600` on interactive controls and `@media (prefers-reduced-motion: reduce)` in global CSS.

4. Security
- In `vercel.json`, add these 4 safe production headers across `/(.*)`: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy: camera=(), microphone=(), geolocation=()`. (Do NOT add a restrictive CSP that could block Google Fonts or styles.)
- In `api/agent.ts`, strictly enforce `POST`, cap user text input lengths (`eventType`, `notes`, `chaosScenario`), wrap user inputs in `<user_brief>...</user_brief>` delimiters to mitigate prompt injection, and sanitize error responses so stack traces or env vars never leak.

FINAL CHECK
Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run build` until all 4 pass with exit code 0. Confirm `api/agent.ts` has zero relative runtime imports.

</details>
