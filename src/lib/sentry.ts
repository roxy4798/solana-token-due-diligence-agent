// Sentry error tracking (round 5) — active ONLY when a DSN is configured.
// Without VITE_SENTRY_DSN the app runs exactly the same, with errors logged
// to the console and shown in the UI. Never commit a real DSN.

import * as Sentry from '@sentry/react'

let initialised = false

export function initSentry(): void {
  const dsn = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_SENTRY_DSN
  if (!dsn || initialised) return
  Sentry.init({
    dsn,
    tracesSampleRate: 0.1,
    sendDefaultPii: false,
  })
  initialised = true
}

export function reportError(err: unknown, context?: Record<string, string>): void {
  if (initialised) {
    Sentry.captureException(err, { extra: context })
  }
  // eslint-disable-next-line no-console
  console.error('[due-diligence-agent]', err, context ?? '')
}

export function sentryEnabled(): boolean {
  return initialised
}
