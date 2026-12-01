import 'dotenv/config'
import { serviceClient } from '../src/ingest/load'
import { makeModelCall } from '../src/extract/anthropic'
import { runExtraction, writeReview } from '../src/extract/run'

const db = serviceClient()
const summary = await runExtraction(db, makeModelCall(process.env.ANTHROPIC_API_KEY))
console.table(summary)
await writeReview(db)
console.log('wrote output/extractions_review.md')
