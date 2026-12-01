import 'dotenv/config'
import { serviceClient } from '../src/ingest/load'
import { runDecide } from '../src/rules/run'

const outcomes = await runDecide(serviceClient())
console.table(outcomes.map((o) => ({ file: o.invoice.fileName, decision: o.decision.decision, wo: o.decision.matchedWorkOrderId, failed: o.decision.failedRules.join(' ') })))
console.log('wrote output/invoice_decisions.csv')
