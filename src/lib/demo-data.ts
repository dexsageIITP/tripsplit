import { computeBalances, simplifyDebts, type ExpenseLite } from './money'
import type { TripWorkspace } from './trips'

export const demoProfile = {
  id: 'demo-aman',
  name: 'Aman Verma',
  email: 'gdg@iitp.ac.in',
}

const tripId = 'demo-rajasthan-trip'
const createdAt = '2026-12-01T08:00:00.000Z'

const memberIds = {
  aman: 'demo-aman',
  riya: 'demo-riya',
  karan: 'demo-karan',
  neha: 'demo-neha',
}

function makeStop(
  id: string,
  position: number,
  city: string,
  detail: string,
  visitDate: string,
  transport: string,
  stayDuration: string,
  icon: string,
  latitude: number,
  longitude: number,
  kind: 'origin' | 'intermediate' | 'destination',
  arrivalAt: string,
  travelMode: string,
): TripWorkspace['stops'][number] {
  return {
    id,
    trip_id: tripId,
    position,
    kind,
    city,
    detail,
    visit_date: visitDate,
    transport,
    duration: '',
    arrival_at: arrivalAt,
    departure_at: null,
    stay_duration: stayDuration,
    travel_mode: travelMode,
    icon,
    latitude,
    longitude,
    coordinates: [latitude, longitude],
    created_at: createdAt,
  }
}

export const demoWorkspace: TripWorkspace = {
  trip: {
    id: tripId,
    name: 'Rajasthan Trip',
    origin: 'Delhi',
    destination: 'Udaipur',
    starts_on: '2026-12-01',
    ends_on: '2026-12-06',
    currency: 'INR',
    status: 'active',
    closed_at: null,
    join_code: 'RAJASTHAN-DEMO',
    created_by: memberIds.aman,
    created_at: createdAt,
  },
  members: [
    {
      trip_id: tripId,
      user_id: memberIds.aman,
      role: 'admin',
      joined_at: createdAt,
      active_from: '2026-12-01',
      active_until: null,
      left_at: null,
      last_left_at: null,
      name: 'Aman Verma',
      initials: 'AV',
      color: 'violet',
      upi_id: null,
    },
    {
      trip_id: tripId,
      user_id: memberIds.riya,
      role: 'member',
      joined_at: createdAt,
      active_from: '2026-12-01',
      active_until: null,
      left_at: null,
      last_left_at: null,
      name: 'Riya Sharma',
      initials: 'RS',
      color: 'coral',
      upi_id: null,
    },
    {
      trip_id: tripId,
      user_id: memberIds.karan,
      role: 'member',
      joined_at: createdAt,
      active_from: '2026-12-01',
      active_until: null,
      left_at: null,
      last_left_at: null,
      name: 'Karan Mehta',
      initials: 'KM',
      color: 'blue',
      upi_id: null,
    },
    {
      trip_id: tripId,
      user_id: memberIds.neha,
      role: 'member',
      joined_at: '2026-12-04T08:00:00.000Z',
      active_from: '2026-12-04',
      active_until: null,
      left_at: null,
      last_left_at: null,
      name: 'Neha Singh',
      initials: 'NS',
      color: 'green',
      upi_id: null,
    },
  ],
  expenses: [
    {
      id: 'demo-expense-hotel',
      trip_id: tripId,
      title: 'Jaipur hotel booking',
      amount_minor: 900_000,
      paid_by_user_id: memberIds.aman,
      spent_on: '2026-12-01',
      category: 'Stay',
      is_fixed: true,
      split_type: 'equal',
      created_by: memberIds.aman,
      created_at: createdAt,
      splits: [
        { memberId: memberIds.aman, shareMinor: 300_000 },
        { memberId: memberIds.riya, shareMinor: 300_000 },
        { memberId: memberIds.karan, shareMinor: 300_000 },
      ],
    },
    {
      id: 'demo-expense-dinner',
      trip_id: tripId,
      title: 'Dinner in Jaipur',
      amount_minor: 240_000,
      paid_by_user_id: memberIds.riya,
      spent_on: '2026-12-02',
      category: 'Food',
      is_fixed: false,
      split_type: 'equal',
      created_by: memberIds.riya,
      created_at: '2026-12-02T18:00:00.000Z',
      splits: [
        { memberId: memberIds.aman, shareMinor: 80_000 },
        { memberId: memberIds.riya, shareMinor: 80_000 },
        { memberId: memberIds.karan, shareMinor: 80_000 },
      ],
    },
    {
      id: 'demo-expense-scooter',
      trip_id: tripId,
      title: 'Scooter rental',
      amount_minor: 120_000,
      paid_by_user_id: memberIds.karan,
      spent_on: '2026-12-04',
      category: 'Transport',
      is_fixed: false,
      split_type: 'equal',
      created_by: memberIds.karan,
      created_at: '2026-12-04T09:00:00.000Z',
      splits: [
        { memberId: memberIds.aman, shareMinor: 30_000 },
        { memberId: memberIds.riya, shareMinor: 30_000 },
        { memberId: memberIds.karan, shareMinor: 30_000 },
        { memberId: memberIds.neha, shareMinor: 30_000 },
      ],
    },
  ],
  payments: [],
  stops: [
    makeStop('demo-stop-delhi', 0, 'Delhi', 'Trip starts here', 'Day 1', '', '1 night', '🏁', 28.6139, 77.209, 'origin', '2026-12-01T09:00:00.000Z', ''),
    makeStop('demo-stop-jaipur', 1, 'Jaipur', 'Hawa Mahal, City Palace, and local dal baati churma', 'Day 2', 'Train', '2 nights', '🏰', 26.9124, 75.7873, 'intermediate', '2026-12-02T13:30:00.000Z', 'train'),
    makeStop('demo-stop-ajmer', 2, 'Ajmer', 'Added on Day 3 · Ajmer Sharif and Ana Sagar Lake', 'Day 3', 'Cab', '1 night', '🕌', 26.4499, 74.6399, 'intermediate', '2026-12-03T10:00:00.000Z', 'car_cab'),
    makeStop('demo-stop-pushkar', 3, 'Pushkar', 'Visit Pushkar Lake and try local malpua', 'Day 4', 'Cab', '1 night', '🪷', 26.4897, 74.5511, 'intermediate', '2026-12-04T09:30:00.000Z', 'car_cab'),
    makeStop('demo-stop-udaipur', 4, 'Udaipur', 'City Palace and an evening by Lake Pichola', 'Day 6', 'Bus', '2 nights', '🛶', 24.5854, 73.7125, 'destination', '2026-12-06T12:00:00.000Z', 'bus'),
  ],
  requests: [],
}

export function getDemoSummary() {
  const expenses: ExpenseLite[] = demoWorkspace.expenses.map((expense) => ({
    id: expense.id,
    amountMinor: expense.amount_minor,
    paidBy: expense.paid_by_user_id,
    spentOn: expense.spent_on,
    category: expense.category,
    splits: expense.splits,
  }))
  const memberIdsInTrip = demoWorkspace.members.map((member) => member.user_id)
  const balances = computeBalances(memberIdsInTrip, expenses)
  const totalSpent = expenses.reduce((sum, expense) => sum + expense.amountMinor, 0)
  const categoryTotals = new Map<string, number>()
  const dayTotals = Array.from({ length: 6 }, (_, index) => ({
    day: index + 1,
    totalMinor: 0,
  }))
  const startTime = new Date(`${demoWorkspace.trip.starts_on}T00:00:00Z`).getTime()

  for (const expense of expenses) {
    categoryTotals.set(
      expense.category,
      (categoryTotals.get(expense.category) ?? 0) + expense.amountMinor,
    )
    const day = Math.floor(
      (new Date(`${expense.spentOn}T00:00:00Z`).getTime() - startTime) / 86_400_000,
    ) + 1
    const dayTotal = dayTotals[day - 1]
    if (dayTotal) dayTotal.totalMinor += expense.amountMinor
  }

  return {
    totalSpent,
    balances,
    categoryTotals: [...categoryTotals].map(([category, totalMinor]) => ({ category, totalMinor })),
    dayTotals,
    transfers: simplifyDebts(balances.net),
  }
}
