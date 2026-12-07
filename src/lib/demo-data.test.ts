import { describe, expect, it } from 'vitest'
import { demoWorkspace, getDemoSummary } from './demo-data'

describe('Rajasthan demonstration trip', () => {
  it('keeps Neha out of expenses from before her Day 4 join date', () => {
    const hotel = demoWorkspace.expenses.find((expense) => expense.title === 'Jaipur hotel booking')
    const dinner = demoWorkspace.expenses.find((expense) => expense.title === 'Dinner in Jaipur')
    const scooter = demoWorkspace.expenses.find((expense) => expense.title === 'Scooter rental')

    expect(demoWorkspace.members.find((member) => member.name === 'Neha Singh')?.active_from).toBe('2026-12-04')
    expect(hotel?.splits.map((split) => split.memberId)).not.toContain('demo-neha')
    expect(dinner?.splits.map((split) => split.memberId)).not.toContain('demo-neha')
    expect(scooter?.splits.map((split) => split.memberId)).toContain('demo-neha')
    expect(demoWorkspace.stops.map((stop) => stop.city)).toEqual([
      'Delhi',
      'Jaipur',
      'Ajmer',
      'Pushkar',
      'Udaipur',
    ])
  })

  it('calculates the sample spend and settlement in paise', () => {
    const summary = getDemoSummary()

    expect(summary.totalSpent).toBe(1_260_000)
    expect(summary.balances.consumed).toEqual({
      'demo-aman': 410_000,
      'demo-riya': 410_000,
      'demo-karan': 410_000,
      'demo-neha': 30_000,
    })
    expect(summary.balances.net).toEqual({
      'demo-aman': 490_000,
      'demo-riya': -170_000,
      'demo-karan': -290_000,
      'demo-neha': -30_000,
    })
    expect(summary.transfers).toHaveLength(3)
    expect(summary.transfers.reduce((sum, transfer) => sum + transfer.amountMinor, 0)).toBe(490_000)
    expect(summary.transfers.every((transfer) => transfer.to === 'demo-aman')).toBe(true)
    expect(summary.transfers.some((transfer) => transfer.from === 'demo-aman')).toBe(false)
    expect(summary.categoryTotals).toEqual([
      { category: 'Stay', totalMinor: 900_000 },
      { category: 'Food', totalMinor: 240_000 },
      { category: 'Transport', totalMinor: 120_000 },
    ])
    expect(summary.dayTotals.map(({ totalMinor }) => totalMinor)).toEqual([
      900_000,
      240_000,
      0,
      120_000,
      0,
      0,
    ])
  })
})
