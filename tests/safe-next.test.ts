import { describe, expect, it } from 'vitest'
import { safeNext } from '../lib/web/safe-next'

describe('safeNext (open redirect protection)', () => {
  it('keeps same-site paths', () => {
    expect(safeNext('/invoices/6')).toBe('/invoices/6')
    expect(safeNext('/held')).toBe('/held')
  })
  it.each(['//evil.com', '/\\evil.com', 'https://evil.com', 'http://evil.com/x', 'javascript:alert(1)', 'evil.com', '', null, undefined, 42])(
    'rejects %s and falls back to /held', (v) => {
      expect(safeNext(v)).toBe('/held')
    })
})
