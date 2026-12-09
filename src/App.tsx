import { useCallback, useRef, useState } from 'react';
import { runAgentTrio, runChaosMode } from './agents/orchestrator';
import { MAX_BUDGET, MAX_GUESTS, MIN_BUDGET, MIN_GUESTS } from './constants/config';
import type { AgentRunResult, EventInput, WarRoomLog } from './types/planner';
import { Header, SavedPlansPanel } from './components/Header';
import { EventForm } from './components/EventForm';
import { ChaosBar, type ChaosAdjustment } from './components/ChaosBar';
import { WarRoom } from './components/WarRoom';
import { AuditDiffPanel } from './components/AuditDiffPanel';
import { PlanWorkspace } from './components/PlanWorkspace';
import { FOCUS_RING } from './utils/format';
import {
  deleteRun,
  loadSavedRuns,
  saveRun,
  updateChecklistItem,
  updateSavedFinalPlan,
  type SavedRun,
} from './utils/storage';
import { validatePlan } from './validators/planValidator';

/**
 * Root application component coordinating event brief submission, live agent orchestration,
 * chaos stress-testing, and saved plan persistence.
 */
export function App() {
  const [saved, setSaved] = useState<SavedRun[]>(() => loadSavedRuns());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [result, setResult] = useState<AgentRunResult | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [planSessionKey, setPlanSessionKey] = useState(0);
  const [logs, setLogs] = useState<WarRoomLog[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retryRef = useRef<(() => void) | null>(null);
  const runningRef = useRef(false);
  const runSeqRef = useRef(0);

  const refreshSaved = useCallback(() => setSaved(loadSavedRuns()), []);

  const executeAgentRun = useCallback(
    async <T,>(options: {
      retry: () => void;
      initialLogs: WarRoomLog[];
      resetBeforeRun?: boolean;
      fallbackError: string;
      runTask: (onLog: (log: WarRoomLog) => void) => Promise<T>;
      onSuccess: (output: T) => void;
    }) => {
      if (runningRef.current) return;
      runningRef.current = true;
      const seq = ++runSeqRef.current;
      retryRef.current = options.retry;
      setRunning(true);
      setError(null);
      setLogs(options.initialLogs);
      if (options.resetBeforeRun) {
        setResult(null);
        setActiveId(null);
        setPlanSessionKey((k) => k + 1);
      }
      try {
        const output = await options.runTask((log) => {
          if (runSeqRef.current === seq) setLogs((prev) => [...prev, log]);
        });
        if (runSeqRef.current !== seq) return;
        options.onSuccess(output);
      } catch (err) {
        if (runSeqRef.current === seq) {
          setError(err instanceof Error ? err.message : options.fallbackError);
        }
      } finally {
        if (runSeqRef.current === seq) {
          runningRef.current = false;
          setRunning(false);
        }
      }
    },
    []
  );

  const generate = useCallback(
    async (input: EventInput) => {
      await executeAgentRun({
        retry: () => void generate(input),
        initialLogs: [],
        resetBeforeRun: true,
        fallbackError: 'Something went wrong while contacting the agents.',
        runTask: (onLog) => runAgentTrio(input, onLog),
        onSuccess: (run) => {
          setResult(run);
          setLogs(run.logs);
          const entry = saveRun(run);
          setActiveId(entry?.id ?? null);
          refreshSaved();
        },
      });
    },
    [executeAgentRun, refreshSaved]
  );

  const chaos = useCallback(
    async (scenario: string, adjust?: ChaosAdjustment) => {
      if (!result || runningRef.current) return;
      const base = result;
      const baseId = activeId;
      const input: EventInput = {
        ...base.input,
        budget: adjust?.budgetFactor
          ? Math.max(MIN_BUDGET, Math.min(MAX_BUDGET, Math.round(base.input.budget * adjust.budgetFactor)))
          : base.input.budget,
        guests: adjust?.guestsFactor
          ? Math.max(MIN_GUESTS, Math.min(MAX_GUESTS, Math.ceil(base.input.guests * adjust.guestsFactor)))
          : base.input.guests,
      };
      await executeAgentRun({
        retry: () => void chaos(scenario, adjust),
        initialLogs: base.logs,
        fallbackError: 'Chaos stress-test failed.',
        runTask: (onLog) => runChaosMode(input, base.finalPlan, scenario, onLog),
        onSuccess: (out) => {
          const next: AgentRunResult = {
            ...base,
            input,
            finalPlan: out.plan,
            finalAudit: out.audit,
            deterministicIssuesFinal: out.deterministicIssues,
            changesMade: [...base.changesMade, ...out.changesMade.map((c) => `Chaos: ${c}`)],
            logs: [...base.logs, ...out.logs],
          };
          setResult(next);
          setLogs(next.logs);
          const entry = saveRun(next, baseId ?? undefined);
          setActiveId(entry?.id ?? baseId);
          refreshSaved();
        },
      });
    },
    [executeAgentRun, result, activeId, refreshSaved]
  );

  const toggleChecklist = (itemId: string, completed: boolean) => {
    if (!result) return;
    setResult({
      ...result,
      finalPlan: {
        ...result.finalPlan,
        checklist: result.finalPlan.checklist.map((c) => (c.id === itemId ? { ...c, completed } : c)),
      },
    });
    if (activeId) {
      updateChecklistItem(activeId, itemId, completed);
      refreshSaved();
    }
  };

  const updateBudgetCost = (itemIndex: number, newCost: number) => {
    if (!result || runningRef.current) return;
    if (itemIndex < 0 || itemIndex >= result.finalPlan.budgetSplit.length) return;
    const sanitizedCost = Number.isFinite(newCost) && newCost >= 0 ? newCost : 0;
    const nextFinalPlan = {
      ...result.finalPlan,
      budgetSplit: result.finalPlan.budgetSplit.map((item, idx) =>
        idx === itemIndex ? { ...item, estimatedCost: sanitizedCost } : item
      ),
    };
    const nextIssues = validatePlan(nextFinalPlan, result.input);
    setResult({
      ...result,
      finalPlan: nextFinalPlan,
      deterministicIssuesFinal: nextIssues,
    });
    if (activeId) {
      updateSavedFinalPlan(activeId, nextFinalPlan, nextIssues);
      refreshSaved();
    }
  };

  const openSaved = (run: SavedRun) => {
    if (runningRef.current) return;
    setResult(run.result);
    setLogs(run.result.logs);
    setActiveId(run.id);
    setPlanSessionKey((k) => k + 1);
    setError(null);
    setHistoryOpen(false);
  };

  const removeSaved = (id: string) => {
    setSaved(deleteRun(id));
    if (id === activeId) setActiveId(null);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <a
        href="#main-content"
        className={`sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-teal-800 ${FOCUS_RING}`}
      >
        Skip to main content
      </a>
      <Header savedCount={saved.length} historyOpen={historyOpen} onToggleHistory={() => setHistoryOpen((v) => !v)} />
      {historyOpen && (
        <SavedPlansPanel
          runs={saved}
          activeId={activeId}
          running={running}
          onLoad={openSaved}
          onDelete={removeSaved}
        />
      )}

      <main id="main-content" tabIndex={-1} className="mx-auto max-w-7xl px-4 py-8 focus:outline-none sm:px-6">
        {error && (
          <div
            role="alert"
            className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-700 bg-red-50 p-4 text-sm text-red-900 print:hidden"
          >
            <p>
              <strong>Something went wrong.</strong> {error}
            </p>
            <button
              type="button"
              onClick={() => retryRef.current?.()}
              disabled={running}
              className={`rounded-md bg-red-800 px-3 py-1.5 font-semibold text-white hover:bg-red-900 disabled:opacity-60 ${FOCUS_RING}`}
            >
              Retry
            </button>
          </div>
        )}

        <div className="grid gap-6 lg:grid-cols-[380px_1fr] lg:items-start print:block">
          <div className="space-y-6 lg:sticky lg:top-6 print:hidden">
            <EventForm running={running} onSubmit={(i) => void generate(i)} />
            {result && <ChaosBar disabled={running} onRun={(s, a) => void chaos(s, a)} />}
          </div>

          <div className="min-w-0 space-y-6">
            <WarRoom logs={logs} running={running} />
            {result && <AuditDiffPanel key={`audit-${planSessionKey}`} result={result} />}
            {result ? (
              <PlanWorkspace
                key={`workspace-${planSessionKey}`}
                result={result}
                running={running}
                onToggleChecklist={toggleChecklist}
                onUpdateBudgetCost={updateBudgetCost}
                onAskDevilsAdvocate={(scenario) => void chaos(scenario)}
              />
            ) : (
              !running && (
                <section
                  aria-labelledby="empty-heading"
                  className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center print:hidden"
                >
                  <h2 id="empty-heading" className="text-lg font-semibold text-slate-900">
                    Your verified plan will appear here
                  </h2>
                  <p className="mt-2 text-sm text-slate-600">
                    Fill in the brief, or try a quick-fill preset, to watch three agents plan, audit and fix your
                    event.
                  </p>
                </section>
              )
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 bg-white print:hidden">
        <p className="mx-auto max-w-7xl px-4 py-4 text-sm text-slate-600 sm:px-6">
          TrioPlan · Plans are saved locally in your browser. AI output can contain mistakes, so verify key details.
        </p>
      </footer>
    </div>
  );
}

export default App;
