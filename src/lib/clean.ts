// Plain cleaning helpers. Every function returns null for a missing or unparseable value,
// never 0 or "" or a guessed default.

const MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']

function isRealDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
}

function iso(y: number, m: number, d: number): string | null {
  if (!isRealDate(y, m, d)) return null
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** Accepts 2026-10-01, 10/08/2026 (US month first), Oct 9, 2026, 16-Oct-2026. */
export function parseDate(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim()
  if (!s) return null
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!)
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) return iso(+m[3]!, +m[1]!, +m[2]!)
  m = s.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})$/)
  if (m) {
    const mi = MONTHS.indexOf(m[1]!.toLowerCase())
    return mi < 0 ? null : iso(+m[3]!, mi + 1, +m[2]!)
  }
  m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/)
  if (m) {
    const mi = MONTHS.indexOf(m[2]!.toLowerCase())
    return mi < 0 ? null : iso(+m[3]!, mi + 1, +m[1]!)
  }
  return null
}

/** "$1,800.00" -> 180000. "N/A", "" and anything else unparseable -> null (unknown). */
export function parseMoneyToCents(raw: string | null | undefined): number | null {
  const s = (raw ?? '').trim().replace(/[$,\s]/g, '')
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null
  const [whole, frac = ''] = s.split('.')
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'))
}

/** US numbers only. (949) 555-0110 -> +19495550110. Anything else -> null. */
export function toE164(raw: string | null | undefined): string | null {
  const digits = (raw ?? '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

export function cleanEmail(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().toLowerCase()
  return s.includes('@') ? s : null
}

/** "costa mesa" -> "Costa Mesa" */
export function canonicalCity(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').split(' ')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ')
}

/** Splits on ; or , and cleans each city. */
export function parseCityList(raw: string | null | undefined): string[] {
  return (raw ?? '').split(/[;,]/).map((c) => c.trim()).filter(Boolean).map(canonicalCity)
}

export function cleanTrade(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
  return s || null
}

export function blankToNull(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim()
  return s === '' ? null : s
}
