import 'dotenv/config'
import { runIngest } from '../src/ingest/load'

const counts = await runIngest()
console.table(counts)
