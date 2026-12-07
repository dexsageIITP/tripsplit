import { describe, expect, it } from 'vitest'
import { findPendingTripPayment } from './payment-status'
import type { TripPayment } from './trips'

const pendingPayment: TripPayment = {
  id: 'payment-1',
  trip_id: 'trip-1',
  payer_user_id: 'sender-1',
  payee_user_id: 'receiver-1',
  amount_minor: 1000,
  status: 'pending',
  created_at: '2026-12-07T00:00:00.000Z',
  responded_at: null,
}

describe('findPendingTripPayment', () => {
  it('only enables receiver confirmation for a pending payment from that sender', () => {
    expect(findPendingTripPayment([pendingPayment], 'sender-1', 'receiver-1')).toBe(pendingPayment)
    expect(findPendingTripPayment([pendingPayment], 'sender-2', 'receiver-1')).toBeUndefined()
    expect(findPendingTripPayment([pendingPayment], 'sender-1', 'receiver-2')).toBeUndefined()
  })

  it('does not return payments that the sender has not left pending', () => {
    expect(findPendingTripPayment(
      [{ ...pendingPayment, status: 'confirmed' }],
      'sender-1',
      'receiver-1',
    )).toBeUndefined()
  })
})
