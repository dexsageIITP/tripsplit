import { describe, expect, it } from 'vitest'
import { buildUpiPaymentUrl, normalizeUpiId } from './upi'

describe('UPI helpers', () => {
  it('allows an empty optional ID and normalizes a provided one', () => {
    expect(normalizeUpiId('  ')).toBeNull()
    expect(normalizeUpiId('  riya@ybl  ')).toBe('riya@ybl')
  })

  it('rejects malformed or oversized UPI IDs', () => {
    expect(() => normalizeUpiId('not-a-vpa')).toThrow('Enter a valid UPI ID')
    expect(() => normalizeUpiId('name@bank@other')).toThrow('Enter a valid UPI ID')
    expect(() => normalizeUpiId(`${'a'.repeat(252)}@bank`)).toThrow('Enter a valid UPI ID')
  })

  it('creates a prefilled, encoded UPI payment link using the exact paise amount', () => {
    const url = new URL(buildUpiPaymentUrl({
      payeeUpiId: 'riya+crew@ybl',
      payeeName: 'Riya & Co',
      amountMinor: 12345,
      tripName: 'Jaipur trip',
    }))

    expect(url.protocol).toBe('upi:')
    expect(url.hostname).toBe('pay')
    expect(url.searchParams.get('pa')).toBe('riya+crew@ybl')
    expect(url.searchParams.get('pn')).toBe('Riya & Co')
    expect(url.searchParams.get('am')).toBe('123.45')
    expect(url.searchParams.get('cu')).toBe('INR')
    expect(url.searchParams.get('tn')).toBe('TripSplit - Jaipur trip')
    expect(url.toString()).not.toContain('+')
    expect(url.toString()).toContain('tn=TripSplit%20-%20Jaipur%20trip')
  })

  it('rejects invalid payment amounts', () => {
    expect(() => buildUpiPaymentUrl({
      payeeUpiId: 'riya@ybl',
      payeeName: 'Riya',
      amountMinor: 0,
      tripName: 'Jaipur trip',
    })).toThrow('positive number of paise')
  })
})
