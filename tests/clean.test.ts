import { describe, expect, it } from 'vitest'
import { parseDate, parseMoneyToCents, toE164, cleanEmail, canonicalCity, parseCityList } from '../src/lib/clean'
import { normalizeAssociationName, normalizeVendorName } from '../src/lib/names'

describe('cleaning', () => {
  it('parses every date format seen in the data to ISO', () => {
    expect(parseDate('2026-10-01')).toBe('2026-10-01')
    expect(parseDate('10/08/2026')).toBe('2026-10-08')
    expect(parseDate('03/31/2027')).toBe('2027-03-31')
    expect(parseDate('Oct 9, 2026')).toBe('2026-10-09')
    expect(parseDate('16-Oct-2026')).toBe('2026-10-16')
  })
  it('returns null for missing or impossible dates', () => {
    expect(parseDate('')).toBeNull()
    expect(parseDate(undefined)).toBeNull()
    expect(parseDate('02/30/2026')).toBeNull()
  })
  it('converts money to integer cents and keeps unknown as null', () => {
    expect(parseMoneyToCents('$2,500')).toBe(250000)
    expect(parseMoneyToCents('$3,000.00')).toBe(300000)
    expect(parseMoneyToCents('5000')).toBe(500000)
    expect(parseMoneyToCents('$3500')).toBe(350000)
    expect(parseMoneyToCents('N/A')).toBeNull()
    expect(parseMoneyToCents('')).toBeNull()
  })
  it('normalizes phones, emails and cities', () => {
    expect(toE164('(949) 555-0110')).toBe('+19495550110')
    expect(toE164('949.555.0110')).toBe('+19495550110')
    expect(toE164('714 555 0188')).toBe('+17145550188')
    expect(toE164('555-0110')).toBeNull()
    expect(cleanEmail('DISPATCH@AquaProPlumbing.example')).toBe('dispatch@aquaproplumbing.example')
    expect(canonicalCity('costa mesa')).toBe('Costa Mesa')
    expect(parseCityList('Irvine, Tustin; Costa Mesa')).toEqual(['Irvine', 'Tustin', 'Costa Mesa'])
  })
  it('keeps Greenline and Green Line as different vendor names', () => {
    expect(normalizeVendorName('Greenline Landscaping')).not.toBe(normalizeVendorName('Green Line Landscape Co'))
  })
  it('matches association name variants but not different associations', () => {
    const a = normalizeAssociationName('Harbor Lights Homeowners Assn')
    expect(normalizeAssociationName('Harbor Lights Homeowners Association')).toBe(a)
    expect(normalizeAssociationName('Palm Vista Villas HOA')).toBe(normalizeAssociationName('Palm Vista Villas'))
    expect(normalizeAssociationName('Willow Bend Comm. Assn.')).toBe(normalizeAssociationName('Willow Bend Community Association'))
    expect(normalizeAssociationName('Palm Vista Villas')).not.toBe(a)
  })
})
