import { defineConfig } from 'vitest/config'
import 'dotenv/config'

// Test files run one at a time. Several of them use the live database (ingest, RLS, end to end) and
// would otherwise see each other's temporary rows.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: 60000, fileParallelism: false } })
