// Live-test config: the default vitest config excludes test/live-*.test.ts
// (they hit real APIs and are slow). `npm run test:live` uses this config.
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/live-workflow.test.ts'],
    environment: 'node',
    testTimeout: 300_000,
  },
})
