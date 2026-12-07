export function normalizeUpiId(value: string): string | null {
  const upiId = value.trim()
  if (!upiId) return null
  if (upiId.length > 255 || !/^[^@\s]+@[^@\s]+$/.test(upiId)) {
    throw new Error('Enter a valid UPI ID, such as name@bank.')
  }
  return upiId
}

export function buildUpiPaymentUrl({
  payeeUpiId,
  payeeName,
  amountMinor,
  tripName,
}: {
  payeeUpiId: string
  payeeName: string
  amountMinor: number
  tripName: string
}) {
  const upiId = normalizeUpiId(payeeUpiId)
  if (!upiId) throw new Error('A UPI ID is required to create a payment link.')
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new RangeError('The payment amount must be a positive number of paise.')
  }

  const amountPaise = BigInt(amountMinor)
  const amount = `${amountPaise / 100n}.${String(amountPaise % 100n).padStart(2, '0')}`
  const query = new URLSearchParams({
    pa: upiId,
    pn: payeeName.slice(0, 80),
    am: amount,
    cu: 'INR',
    tn: `TripSplit - ${tripName}`.slice(0, 80),
  })

  return `upi://pay?${query.toString().replace(/\+/g, '%20')}`
}
