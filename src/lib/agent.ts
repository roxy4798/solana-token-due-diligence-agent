// The agent framework layer: a MASTRA Workflow over the pipeline steps in
// pipeline.ts (the framework-free logic). Mastra is the chosen agent
// framework (see README for why it beat LangGraph/ElizaOS for this pipeline).
//
// IMPORTANT runtime note (verified while building): @mastra/core is a
// Node.js framework — it imports node builtins (fs, async_hooks, crypto,
// stream) that cannot run in a browser bundle. So the Mastra workflow runs
// in Node (CLI-adjacent paths, live Vitest, eval harness), while the web app
// runs the SAME pipeline functions through a sequential runner
// (browserAgent.ts). One logic, two runtimes — the workflow and the browser
// runner both call pipeline.ts, so they cannot diverge.
//
// The optional LLM narrative node lives in the CLI (scripts/due-diligence.mjs)
// behind OPENAI_API_KEY; the workflow itself is fully deterministic.

import { createStep, createWorkflow } from '@mastra/core/workflows'
import { z } from 'zod'
import { buildNarrative } from './memo'
import {
  assembleResult,
  emit,
  fetchHoldersStep,
  fetchMarketStep,
  fetchOnchainStep,
  newRunCtx,
  type PipelineState,
  type RunCtx,
  resolveInput,
  scoreMemoStep,
  verifyStep,
} from './pipeline'
import { reportError } from './sentry'
import type { RunTrace } from './trace'
import { endTrace } from './trace'
import type { DueDiligenceResult, LogEntry } from './types'

// Per-run context for Mastra steps (looked up by runId, since Mastra step
// inputs must be serialisable schemas).
const ctxByRunId = new Map<string, RunCtx>()

const stateSchema = z.object({
  runId: z.string(),
  input: z.string(),
  mode: z.enum(['address', 'ticker']).optional(),
  address: z.string().nullable().optional(),
  coinId: z.string().nullable().optional(),
  name: z.string().optional(),
  symbol: z.string().optional(),
  image: z.string().optional(),
  market: z.any().optional(),
  chart: z.any().optional(),
  onchain: z.any().optional(),
  onchainExtra: z.any().optional(),
  holders: z.any().optional(),
  mint: z.any().optional(),
  peers: z.any().optional(),
  crossChecks: z.array(z.any()).optional(),
  checks: z.array(z.any()).optional(),
  score: z.number().optional(),
  verdict: z.string().optional(),
  verdictTone: z.enum(['good', 'mixed', 'bad']).optional(),
  flags: z.array(z.any()).optional(),
  narrative: z.array(z.string()).optional(),
  sources: z.array(z.any()).optional(),
  generatedAt: z.string().optional(),
  errors: z.array(z.string()).optional(),
})

type State = z.infer<typeof stateSchema>

function toPipeline(s: State): PipelineState {
  return s as unknown as PipelineState
}
function fromPipeline(s: PipelineState): State {
  return s as unknown as State
}

const resolveStep = createStep({
  id: 'resolve',
  inputSchema: z.object({ runId: z.string(), input: z.string() }),
  outputSchema: stateSchema,
  retries: 1,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await resolveInput(ctx, inputData.runId, inputData.input))
  },
})

const marketStep = createStep({
  id: 'fetch-market',
  inputSchema: stateSchema,
  outputSchema: stateSchema,
  retries: 2,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await fetchMarketStep(ctx, toPipeline(inputData)))
  },
})

const onchainStep = createStep({
  id: 'fetch-onchain',
  inputSchema: stateSchema,
  outputSchema: stateSchema,
  retries: 2,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await fetchOnchainStep(ctx, toPipeline(inputData)))
  },
})

const holdersStep = createStep({
  id: 'fetch-holders',
  inputSchema: stateSchema,
  outputSchema: stateSchema,
  retries: 2,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await fetchHoldersStep(ctx, toPipeline(inputData)))
  },
})

const verifyStepMastra = createStep({
  id: 'verify',
  inputSchema: stateSchema,
  outputSchema: stateSchema,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await verifyStep(ctx, toPipeline(inputData)))
  },
})

const scoreMemoStepMastra = createStep({
  id: 'score-memo',
  inputSchema: stateSchema,
  outputSchema: stateSchema,
  execute: async ({ inputData }) => {
    const ctx = ctxByRunId.get(inputData.runId)
    if (!ctx) throw new Error('Internal error: run context missing')
    return fromPipeline(await scoreMemoStep(ctx, toPipeline(inputData)))
  },
})

export const dueDiligenceWorkflow = createWorkflow({
  id: 'token-due-diligence',
  inputSchema: z.object({ runId: z.string(), input: z.string() }),
  outputSchema: stateSchema,
})
  .then(resolveStep)
  .then(marketStep)
  .then(onchainStep)
  .then(holdersStep)
  .then(verifyStepMastra)
  .then(scoreMemoStepMastra)
  .commit()

export interface RunOutcome {
  result: DueDiligenceResult
  trace: RunTrace
}

/** Run the Mastra workflow (Node runtime). */
export async function runDueDiligence(
  input: string,
  onLog: (e: LogEntry) => void,
): Promise<RunOutcome> {
  const ctx = newRunCtx(input, onLog)
  const runId = ctx.trace.runId
  ctxByRunId.set(runId, ctx)
  try {
    emit(
      ctx,
      'Agent started',
      'running',
      'Investigating — plan: resolve → market → onchain → holders → verify → memo.',
    )
    const run = await dueDiligenceWorkflow.createRun()
    const out = await run.start({ inputData: { runId, input } })
    const status = (out as { status?: string }).status
    if (status && status !== 'success') {
      const err = (out as { error?: unknown }).error
      throw new Error(err instanceof Error ? err.message : `Workflow failed with status ${status}.`)
    }
    const finalState = (out as { result?: State }).result ?? (out as unknown as State)
    const result = assembleResult(input, toPipeline(finalState))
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
  } finally {
    ctxByRunId.delete(runId)
  }
}
