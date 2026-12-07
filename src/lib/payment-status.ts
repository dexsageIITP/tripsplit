import type { TripPayment } from './trips'

export function findPendingTripPayment(
  payments: readonly TripPayment[],
  payerUserId: string,
  payeeUserId: string,
): TripPayment | undefined {
  return payments.find((payment) =>
    payment.status === 'pending'
    && payment.payer_user_id === payerUserId
    && payment.payee_user_id === payeeUserId)
}
