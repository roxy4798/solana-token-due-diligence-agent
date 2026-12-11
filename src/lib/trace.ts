// Structured local tracing — the observability layer (round 5).
// Every agent run records: run id, each step (name, start/end, latency,
// status), each tool call (tool, endpoint, latency, status), and errors.
// No Phoenix/LangSmith key is available in this environment, so remote
// tracing is NOT wired; instead the full trace is shown in the UI
// (Trace panel) and can be downloaded as JSON. The shape mirrors what a
// remote tracer would receive, so wiring Phoenix later is a one-line change
// (set PHOENIX_API_KEY / LANGSMITH_API_KEY — see README).
// Nothing sensitive is recorded: no API keys, no wallet data.

export interface TraceToolCall {
  tool: string
  endpoint: string
  startedAt: string
  ms: number
  status: 'ok' | 'error' | 'skipped'
  detail?: string
}

export interface TraceStep {
  name: string
  startedAt: string
  endedAt?: string
  ms?: number
  status: 'running' | 'ok' | 'error' | 'skipped'
  toolCalls: TraceToolCall[]
  error?: string
}

export interface RunTrace {
  runId: string
  input: string
  startedAt: string
  endedAt?: string
  ms?: number
  status: 'running' | 'ok' | 'error'
  steps: TraceStep[]
}

export function newTrace(input: string): RunTrace {
  return {
    runId: `run_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    input,
    startedAt: new Date().toISOString(),
    status: 'running',
    steps: [],
  }
}

export function startStep(trace: RunTrace, name: string): TraceStep {
  const step: TraceStep = {
    name,
    startedAt: new Date().toISOString(),
    status: 'running',
    toolCalls: [],
  }
  trace.steps.push(step)
  return step
}

export function endStep(step: TraceStep, status: 'ok' | 'error' | 'skipped', error?: string): void {
  step.endedAt = new Date().toISOString()
  step.ms = new Date(step.endedAt).getTime() - new Date(step.startedAt).getTime()
  step.status = status
  if (error) step.error = error
}

export function addToolCall(
  step: TraceStep,
  tool: string,
  endpoint: string,
  startedAt: string,
  status: 'ok' | 'error' | 'skipped',
  detail?: string,
): void {
  step.toolCalls.push({
    tool,
    endpoint,
    startedAt,
    ms: Date.now() - new Date(startedAt).getTime(),
    status,
    detail,
  })
}

export function endTrace(trace: RunTrace, status: 'ok' | 'error'): void {
  trace.endedAt = new Date().toISOString()
  trace.ms = new Date(trace.endedAt).getTime() - new Date(trace.startedAt).getTime()
  trace.status = status
}

/** Timed wrapper: runs fn, records the tool call on the step, rethrows. */
export async function tracedCall<T>(
  step: TraceStep,
  tool: string,
  endpoint: string,
  fn: () => Promise<T>,
): Promise<T> {
  const startedAt = new Date().toISOString()
  try {
    const out = await fn()
    addToolCall(step, tool, endpoint, startedAt, 'ok')
    return out
  } catch (err) {
    addToolCall(
      step,
      tool,
      endpoint,
      startedAt,
      'error',
      err instanceof Error ? err.message : String(err),
    )
    throw err
  }
}
