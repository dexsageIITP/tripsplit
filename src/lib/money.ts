export type Minor = number
export type DateStr = string

export interface MemberWindow {
  id: string
  activeFrom: DateStr
  activeUntil: DateStr | null
}

export interface SplitRow {
  memberId: string
  shareMinor: Minor
  forced?: boolean
}

export interface ExpenseLite {
  id: string
  amountMinor: Minor
  paidBy: string
  spentOn: DateStr
  category: string
  splits: SplitRow[]
}

export interface Transfer {
  from: string
  to: string
  amountMinor: Minor
}

export interface PaymentLite {
  payerId: string
  payeeId: string
  amountMinor: Minor
  status: 'pending' | 'confirmed' | 'declined'
}

const moneyFormatters = new Map<string, Intl.NumberFormat>()

export function isEligible(member: MemberWindow, spentOn: DateStr) {
  return member.activeFrom <= spentOn && (member.activeUntil === null || spentOn <= member.activeUntil)
}

export function eligibleIds(members: MemberWindow[], spentOn: DateStr) {
  return members.filter((member) => isEligible(member, spentOn)).map((member) => member.id)
}

export function parseMoney(input: string): Minor | null {
  const match = input.trim().replace(/,/g, '').match(/^(\d{1,12})(?:\.(\d{1,2}))?$/)
  if (!match) return null
  const amount = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0') || '0')
  return Number.isSafeInteger(amount) ? amount : null
}

export function formatMoney(minor: Minor, currency = 'INR') {
  if (!Number.isSafeInteger(minor)) throw new Error('INVALID_MINOR_AMOUNT')
  const code = currency.toUpperCase()
  let formatter = moneyFormatters.get(code)
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-IN', { style: 'currency', currency: code })
    moneyFormatters.set(code, formatter)
  }
  return formatter.format(minor / 100)
}

function hash32(value: string) {
  let hash = 2166136261
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function assertMinor(value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('INVALID_MINOR_AMOUNT')
}

export function splitEqual(total: Minor, ids: string[], seed = ''): Record<string, Minor> {
  assertMinor(total)
  if (ids.length === 0) throw new Error('NO_PARTICIPANTS')
  if (new Set(ids).size !== ids.length) throw new Error('DUPLICATE_PARTICIPANT')

  const sorted = [...ids].sort()
  const base = Math.floor(total / sorted.length)
  const remainder = total - base * sorted.length
  const start = seed ? hash32(seed) % sorted.length : 0
  const shares: Record<string, Minor> = {}

  sorted.forEach((id, index) => {
    shares[id] = base + (((index - start + sorted.length) % sorted.length) < remainder ? 1 : 0)
  })

  return shares
}

export function checkExact(total: Minor, shares: Record<string, Minor>) {
  assertMinor(total)
  const amounts = Object.values(shares)
  amounts.forEach(assertMinor)
  const sum = amounts.reduce((current, value) => current + value, 0)
  if (!Number.isSafeInteger(sum)) throw new Error('UNSAFE_MINOR_SUM')
  return { ok: sum === total, remaining: total - sum }
}

export function computeBalances(memberIds: string[], expenses: ExpenseLite[]) {
  const paid: Record<string, Minor> = Object.fromEntries(memberIds.map((id) => [id, 0]))
  const consumed: Record<string, Minor> = Object.fromEntries(memberIds.map((id) => [id, 0]))

  for (const expense of expenses) {
    assertMinor(expense.amountMinor)
    const nextPaid = (paid[expense.paidBy] ?? 0) + expense.amountMinor
    if (!Number.isSafeInteger(nextPaid)) throw new Error('UNSAFE_MINOR_SUM')
    paid[expense.paidBy] = nextPaid

    const splitMembers = new Set<string>()
    let splitTotal = 0
    for (const split of expense.splits) {
      assertMinor(split.shareMinor)
      if (splitMembers.has(split.memberId)) throw new Error('DUPLICATE_SPLIT_MEMBER')
      splitMembers.add(split.memberId)
      splitTotal += split.shareMinor
      if (!Number.isSafeInteger(splitTotal)) throw new Error('UNSAFE_MINOR_SUM')
      const nextConsumed = (consumed[split.memberId] ?? 0) + split.shareMinor
      if (!Number.isSafeInteger(nextConsumed)) throw new Error('UNSAFE_MINOR_SUM')
      consumed[split.memberId] = nextConsumed
    }
    if (splitTotal !== expense.amountMinor) throw new Error('SPLITS_DO_NOT_MATCH_EXPENSE')
  }

  const memberSet = new Set([...Object.keys(paid), ...Object.keys(consumed)])
  const net: Record<string, Minor> = {}
  for (const id of memberSet) net[id] = (paid[id] ?? 0) - (consumed[id] ?? 0)
  return { paid, consumed, net }
}

export function applyConfirmedPayments(net: Record<string, Minor>, payments: PaymentLite[]) {
  const adjusted = { ...net }

  for (const payment of payments) {
    if (payment.status !== 'confirmed') continue
    if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0) {
      throw new Error('INVALID_PAYMENT_AMOUNT')
    }
    if (payment.payerId === payment.payeeId) throw new Error('PAYMENT_PARTICIPANTS_MUST_DIFFER')
    if (adjusted[payment.payerId] === undefined || adjusted[payment.payeeId] === undefined) {
      throw new Error('PAYMENT_MEMBER_BALANCE_MISSING')
    }

    const payerBalance = adjusted[payment.payerId] + payment.amountMinor
    const payeeBalance = adjusted[payment.payeeId] - payment.amountMinor
    if (!Number.isSafeInteger(payerBalance) || !Number.isSafeInteger(payeeBalance)) {
      throw new Error('UNSAFE_MINOR_SUM')
    }
    adjusted[payment.payerId] = payerBalance
    adjusted[payment.payeeId] = payeeBalance
  }

  return adjusted
}

function greedySettle(people: { id: string; net: Minor }[]): Transfer[] {
  const creditors = people
    .filter((person) => person.net > 0)
    .map((person) => ({ ...person }))
    .sort((a, b) => b.net - a.net || a.id.localeCompare(b.id))
  const debtors = people
    .filter((person) => person.net < 0)
    .map((person) => ({ id: person.id, net: -person.net }))
    .sort((a, b) => b.net - a.net || a.id.localeCompare(b.id))

  const transfers: Transfer[] = []
  let creditorIndex = 0
  let debtorIndex = 0

  while (creditorIndex < creditors.length && debtorIndex < debtors.length) {
    const amountMinor = Math.min(creditors[creditorIndex].net, debtors[debtorIndex].net)
    transfers.push({
      from: debtors[debtorIndex].id,
      to: creditors[creditorIndex].id,
      amountMinor,
    })
    creditors[creditorIndex].net -= amountMinor
    debtors[debtorIndex].net -= amountMinor
    if (creditors[creditorIndex].net === 0) creditorIndex += 1
    if (debtors[debtorIndex].net === 0) debtorIndex += 1
  }

  return transfers
}

function exactGroups(people: { id: string; net: Minor }[]) {
  const size = 1 << people.length
  const sums = new Array<number>(size).fill(0)
  const groupCount = new Int8Array(size).fill(-1)
  const chosenGroup = new Uint32Array(size)
  groupCount[0] = 0

  for (let mask = 1; mask < size; mask += 1) {
    const lowestBit = mask & -mask
    sums[mask] = sums[mask ^ lowestBit] + people[31 - Math.clz32(lowestBit)].net
    if (sums[mask] !== 0) continue

    for (let group = mask; group > 0; group = (group - 1) & mask) {
      if ((group & lowestBit) === 0 || sums[group] !== 0 || groupCount[mask ^ group] < 0) continue
      const count = groupCount[mask ^ group] + 1
      if (count > groupCount[mask]) {
        groupCount[mask] = count
        chosenGroup[mask] = group
      }
    }
  }

  const groups: { id: string; net: Minor }[][] = []
  let remaining = size - 1
  while (remaining > 0) {
    const group = chosenGroup[remaining]
    if (group === 0) throw new Error('SETTLEMENT_PARTITION_FAILED')
    groups.push(people.filter((_, index) => (group & (1 << index)) !== 0))
    remaining ^= group
  }
  return groups
}

export function simplifyDebts(net: Record<string, Minor>): Transfer[] {
  const people = Object.entries(net)
    .filter(([, value]) => value !== 0)
    .map(([id, value]) => {
      if (!Number.isSafeInteger(value)) throw new Error('INVALID_MINOR_AMOUNT')
      return { id, net: value }
    })
    .sort((a, b) => a.id.localeCompare(b.id))

  const total = people.reduce((sum, person) => sum + person.net, 0)
  if (!Number.isSafeInteger(total)) throw new Error('UNSAFE_MINOR_SUM')
  if (total !== 0) throw new Error('UNBALANCED_TOTALS')
  if (people.length === 0) return []
  if (people.length > 16) return greedySettle(people)

  return exactGroups(people).flatMap(greedySettle)
}
