// Browser runner: executes the SAME pipeline steps as the Mastra workflow,
// sequentially, in the browser. @mastra/core cannot be bundled for the
// browser (it needs node builtins), so the web app uses this thin runner
// instead of the workflow object — same functions, same order, same retries
// (inside each step), same trace. See agent.ts for the full explanation.

import { buildNarrative } from './memo'
import {
  assembleResult,
  emit,
  fetchHoldersStep,
  fetchMarketStep,
  fetchOnchainStep,
  newRunCtx,
  resolveInput,
  scoreMemoStep,
  verifyStep,
} from './pipeline'
import { reportError } from './sentry'
import type { RunTrace } from './trace'
import { endTrace } from './trace'
import type { DueDiligenceResult, LogEntry } from './types'

export interface RunOutcome {
  result: DueDiligenceResult
  trace: RunTrace
}

export async function runDueDiligenceBrowser(
  input: string,
  onLog: (e: LogEntry) => void,
): Promise<RunOutcome> {
  const ctx = newRunCtx(input, onLog)
  try {
    emit(
      ctx,
      'Agent started',
      'running',
      `Investigating "${input}" — plan: resolve → market → onchain → holders → verify → memo.`,
    )
    let state = await resolveInput(ctx, ctx.trace.runId, input)
    state = await fetchMarketStep(ctx, state)
    state = await fetchOnchainStep(ctx, state)
    state = await fetchHoldersStep(ctx, state)
    state = await verifyStep(ctx, state)
    state = await scoreMemoStep(ctx, state)
    const result = assembleResult(input, state)
    result.narrative = buildNarrative(result)
    endTrace(ctx.trace, 'ok')
    emit(
      ctx,
      'Agent finished',
      'done',
      `Memo ready — score ${result.score}/100, ${result.flags.length} flags, ${result.sources.length} sourced numbers.`,
    )
    return { result, trace: ctx.trace }
  } catch (err) {
    endTrace(ctx.trace, 'error')
    reportError(err, { input })
    emit(ctx, 'Agent failed', 'failed', err instanceof Error ? err.message : 'Unknown error.')
    throw err
  }
}
