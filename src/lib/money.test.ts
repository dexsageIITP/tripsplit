import { describe, expect, it } from 'vitest'
import {
  applyConfirmedPayments,
  checkExact,
  computeBalances,
  eligibleIds,
  formatMoney,
  parseMoney,
  simplifyDebts,
  splitEqual,
  type ExpenseLite,
} from './money'

describe('money helpers', () => {
  it('parses rupee strings without floating-point arithmetic', () => {
    expect(parseMoney('1,234.5')).toBe(123450)
    expect(parseMoney('12.34')).toBe(1234)
    expect(parseMoney('12.345')).toBeNull()
    expect(parseMoney('₹12')).toBeNull()
    expect(parseMoney('999999999999.99')).toBe(99999999999999)
  })

  it('distributes remainder paise deterministically and exactly', () => {
    const shares = splitEqual(100001, ['karan', 'aman', 'riya'], 'hotel')
    expect(shares).toEqual(splitEqual(100001, ['riya', 'karan', 'aman'], 'hotel'))
    expect(Object.values(shares).sort()).toEqual([33333, 33334, 33334])
    expect(Object.values(shares).reduce((sum, share) => sum + share, 0)).toBe(100001)
  })

  it('uses inclusive date windows for late joiners and early leavers', () => {
    const ids = eligibleIds([
      { id: 'neha', activeFrom: '2026-12-04', activeUntil: null },
      { id: 'karan', activeFrom: '2026-12-01', activeUntil: '2026-12-05' },
    ], '2026-12-05')
    expect(ids).toEqual(['neha', 'karan'])
    expect(eligibleIds([
      { id: 'neha', activeFrom: '2026-12-04', activeUntil: null },
      { id: 'karan', activeFrom: '2026-12-01', activeUntil: '2026-12-05' },
    ], '2026-12-06')).toEqual(['neha'])
  })

  it('computes net balances from paid and consumed amounts', () => {
    const expenses: ExpenseLite[] = [{
      id: 'dinner',
      amountMinor: 10000,
      paidBy: 'aman',
      spentOn: '2026-12-01',
      category: 'Food',
      splits: [{ memberId: 'aman', shareMinor: 5000 }, { memberId: 'riya', shareMinor: 5000 }],
    }]
    expect(computeBalances(['aman', 'riya'], expenses).net).toEqual({ aman: 5000, riya: -5000 })
    expect(() => computeBalances(['aman', 'riya'], [{
      ...expenses[0],
      splits: [{ memberId: 'aman', shareMinor: 4000 }, { memberId: 'riya', shareMinor: 5000 }],
    }])).toThrow('SPLITS_DO_NOT_MATCH_EXPENSE')
  })

  it('only offsets balances for recipient-confirmed payments', () => {
    const net = { aman: -1000, riya: 1000 }
    const adjusted = applyConfirmedPayments(net, [
      { payerId: 'aman', payeeId: 'riya', amountMinor: 400, status: 'confirmed' },
      { payerId: 'aman', payeeId: 'riya', amountMinor: 300, status: 'pending' },
      { payerId: 'aman', payeeId: 'riya', amountMinor: 200, status: 'declined' },
    ])

    expect(adjusted).toEqual({ aman: -600, riya: 600 })
    expect(net).toEqual({ aman: -1000, riya: 1000 })
    expect(simplifyDebts(adjusted)).toEqual([{ from: 'aman', to: 'riya', amountMinor: 600 }])
  })

  it('reduces circular balances to no transfers and finds an exact minimum plan', () => {
    expect(simplifyDebts({ a: 0, b: 0, c: 0 })).toEqual([])
    expect(simplifyDebts({ a: 800, b: 700, c: 300, d: 200, e: -1000, f: -1000 })).toHaveLength(4)
    const plan = simplifyDebts({ a: 1000, b: -400, c: -600 })
    expect(plan).toHaveLength(2)
    expect(plan.reduce((sum, transfer) => sum + transfer.amountMinor, 0)).toBe(1000)
    expect(() => simplifyDebts({ a: 10, b: -5 })).toThrow('UNBALANCED_TOTALS')
  })

  it('formats paise for display only', () => {
    expect(formatMoney(12345678)).toContain('1,23,456.78')
    expect(checkExact(1000, { a: 400, b: 600 })).toEqual({ ok: true, remaining: 0 })
  })
})
