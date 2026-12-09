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
  P --> V["Payload Limit, Action, Input & Chaos Sanitization (server/agentHandler.ts)"]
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
- **Resilient Free-Tier Model Fallback:** Automatically retries HTTP `429`/`503` responses with a 500ms backoff across `[primaryModel, 'gemini-3.8-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash-lite']` (deduplicated, max 2 fallback hops, 25s per attempt, 55s total timeout budget within Vercel's 60s limit).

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

Run strict TypeScript checking, ESLint (`--max-warnings 0`), the Vitest unit & UI/a11y test suite (80 tests across 9 files), and the production build:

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
