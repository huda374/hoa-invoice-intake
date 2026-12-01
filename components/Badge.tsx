import type { Status } from '../lib/web/data'

// Colour only for meaning, and always with words so it never relies on colour alone.
const STYLE: Record<Status, { label: string; cls: string }> = {
  ready_auto: { label: 'Approved automatically', cls: 'bg-green-100 text-green-900 ring-green-600/30' },
  ready_released: { label: 'Released by a person', cls: 'bg-blue-100 text-blue-900 ring-blue-600/30' },
  held: { label: 'Held for review', cls: 'bg-amber-100 text-amber-950 ring-amber-600/40' },
  rejected_duplicate: { label: 'Rejected: duplicate', cls: 'bg-red-100 text-red-900 ring-red-600/30' },
  rejected_person: { label: 'Rejected by a person', cls: 'bg-red-100 text-red-900 ring-red-600/30' },
}

export function StatusBadge({ status }: { status: Status }) {
  const s = STYLE[status]
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-sm font-medium ring-1 ring-inset ${s.cls}`}>{s.label}</span>
}

export function ResultBadge({ outcome }: { outcome: string }) {
  const s = outcome === 'pass' ? ['Passed', 'bg-green-100 text-green-900'] : outcome === 'fail' ? ['Failed', 'bg-red-100 text-red-900'] : ['Could not check', 'bg-amber-100 text-amber-950']
  return <span className={`inline-block rounded px-2 py-0.5 text-sm font-medium ${s[1]}`}>{s[0]}</span>
}
