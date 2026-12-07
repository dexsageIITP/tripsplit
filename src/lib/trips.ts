import type {
  Database,
  ExpenseSplitRow,
  JoinRequestRow,
  ProfileRow,
  ProfileUpiIdRow,
  TripExpenseRow,
  TripMemberRow,
  TripPaymentRow,
  TripRow,
  TripStopRow,
} from './database.types'
import { supabase } from './supabase'

type Client = NonNullable<typeof supabase>

export interface TripMember extends TripMemberRow {
  name: string
  initials: string
  color: string
  upi_id: string | null
}

export interface TripExpense extends TripExpenseRow {
  splits: { memberId: string; shareMinor: number }[]
}

export interface TripStop extends TripStopRow {
  coordinates: [number, number] | null
}

export type TripPayment = TripPaymentRow

export interface PendingJoinRequest extends JoinRequestRow {
  name: string
  email: string
}

export interface TripWorkspace {
  trip: TripRow
  members: TripMember[]
  expenses: TripExpense[]
  payments: TripPayment[]
  stops: TripStop[]
  requests: PendingJoinRequest[]
}

export interface MyTrip extends TripRow {
  is_admin: boolean
}

function requireSupabase(): Client {
  if (!supabase) throw new Error('Supabase is not configured.')
  return supabase
}

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message)
  if (result.data === null) throw new Error('The server returned no data.')
  return result.data
}

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? '').join('')
}

const memberColors = ['violet', 'coral', 'blue', 'green']

export async function loadMyTrips(userId: string): Promise<MyTrip[]> {
  const client = requireSupabase()
  const memberships = unwrap(await client.from('trip_members').select('trip_id, role').eq('user_id', userId))
  if (memberships.length === 0) return []
  const trips = unwrap(await client.from('trips').select('*').in('id', memberships.map(({ trip_id }) => trip_id)).order('starts_on'))
  const rolesByTrip = new Map(memberships.map(({ trip_id, role }) => [trip_id, role]))
  return trips.map((trip) => ({ ...trip, is_admin: rolesByTrip.get(trip.id) === 'admin' }))
}

export async function loadTripWorkspace(tripId: string): Promise<TripWorkspace> {
  const client = requireSupabase()
  const [tripResult, memberResult, expenseResult, stopResult, paymentResult] = await Promise.all([
    client.from('trips').select('*').eq('id', tripId).single(),
    client.from('trip_members').select('*').eq('trip_id', tripId).order('joined_at'),
    client.from('trip_expenses').select('*').eq('trip_id', tripId).order('spent_on', { ascending: false }),
    client.from('trip_stops').select('*').eq('trip_id', tripId).order('position'),
    client.from('trip_payments').select('*').eq('trip_id', tripId).order('created_at', { ascending: false }),
  ])
  const trip = unwrap(tripResult)
  const memberships = unwrap(memberResult)
  const expenses = unwrap(expenseResult)
  const stops = unwrap(stopResult)
  const payments = unwrap(paymentResult)
  const memberIds = memberships.map(({ user_id }) => user_id)
  const [requestResult, splitResult, upiResult] = await Promise.all([
    client.from('trip_join_requests').select('*').eq('trip_id', tripId).eq('status', 'pending').order('requested_at'),
    expenses.length
      ? client.from('trip_expense_splits').select('*').in('expense_id', expenses.map(({ id }) => id))
      : Promise.resolve({ data: [] as ExpenseSplitRow[], error: null }),
    memberIds.length
      ? client.from('profile_upi_ids').select('user_id, upi_id').in('user_id', memberIds)
      : Promise.resolve({ data: [] as ProfileUpiIdRow[], error: null }),
  ])
  const requests = unwrap(requestResult)
  const profileIds = [...new Set([...memberIds, ...requests.map(({ user_id }) => user_id)])]
  const profiles = profileIds.length
    ? unwrap(await client.from('profiles').select('*').in('id', profileIds))
    : []
  const splits = unwrap(splitResult)

  const profileById = new Map<string, ProfileRow>(profiles.map((profile) => [profile.id, profile]))
  const upiByUserId = new Map(unwrap(upiResult).map(({ user_id, upi_id }) => [user_id, upi_id]))
  const members: TripMember[] = memberships.map((member, index) => {
    const name = profileById.get(member.user_id)?.full_name || 'Trip member'
    return {
      ...member,
      name,
      initials: initials(name),
      color: memberColors[index % memberColors.length],
      upi_id: upiByUserId.get(member.user_id) ?? null,
    }
  })
  const requestsWithNames: PendingJoinRequest[] = requests.map((request) => {
    const profile = profileById.get(request.user_id)
    return { ...request, name: profile?.full_name || 'New traveler', email: '' }
  })
  const splitsByExpense = new Map<string, ExpenseSplitRow[]>()
  for (const split of splits) {
    const current = splitsByExpense.get(split.expense_id) ?? []
    current.push(split)
    splitsByExpense.set(split.expense_id, current)
  }
  const tripExpenses: TripExpense[] = expenses.map((expense) => ({
    ...expense,
    splits: (splitsByExpense.get(expense.id) ?? []).map((split) => ({
      memberId: split.user_id,
      shareMinor: split.share_minor,
    })),
  }))

  return {
    trip,
    members,
    expenses: tripExpenses,
    payments,
    stops: stops.map((stop) => ({
      ...stop,
      coordinates: stop.latitude === null || stop.longitude === null
        ? null
        : [stop.latitude, stop.longitude] as [number, number],
    })),
    requests: requestsWithNames,
  }
}

export async function createTrip(name: string, startsOn: string, endsOn: string) {
  const client = requireSupabase()
  return unwrap(await client.rpc('create_trip', { p_name: name, p_starts_on: startsOn, p_ends_on: endsOn }))
}

export async function deleteTrip(tripId: string) {
  const client = requireSupabase()
  const { error } = await client.rpc('delete_trip', { p_trip_id: tripId })
  if (error) throw new Error(error.message)
}

export async function saveUserUpiId(userId: string, upiId: string | null) {
  const client = requireSupabase()
  if (upiId === null) {
    const { error } = await client.from('profile_upi_ids').delete().eq('user_id', userId)
    if (error) throw new Error(error.message)
    return
  }

  const { error } = await client
    .from('profile_upi_ids')
    .upsert({ user_id: userId, upi_id: upiId }, { onConflict: 'user_id' })
  if (error) throw new Error(error.message)
}

export async function requestToJoin(code: string) {
  const client = requireSupabase()
  return unwrap(await client.rpc('request_to_join', { p_join_code: code }))
}

export async function reviewJoinRequest(requestId: string, approve: boolean) {
  const client = requireSupabase()
  const { error } = await client.rpc('review_join_request', { p_request_id: requestId, p_approve: approve })
  if (error) throw new Error(error.message)
}

export async function addTripStop(
  tripId: string,
  stop: Omit<Database['public']['Functions']['add_trip_stop']['Args'], 'p_trip_id'>,
) {
  const client = requireSupabase()
  return unwrap(await client.rpc('add_trip_stop', { p_trip_id: tripId, ...stop }))
}

export async function addTripExpense(
  tripId: string,
  expense: Omit<Database['public']['Functions']['create_trip_expense']['Args'], 'p_trip_id'>,
) {
  const client = requireSupabase()
  return unwrap(await client.rpc('create_trip_expense', { p_trip_id: tripId, ...expense }))
}

export async function createTripPayment(tripId: string, payeeUserId: string, amountMinor: number) {
  const client = requireSupabase()
  return unwrap(await client.rpc('create_trip_payment', {
    p_trip_id: tripId,
    p_payee_user_id: payeeUserId,
    p_amount_minor: amountMinor,
  }))
}

export async function recordReceivedTripPayment(tripId: string, payerUserId: string, amountMinor: number) {
  const client = requireSupabase()
  return unwrap(await client.rpc('record_received_trip_payment', {
    p_trip_id: tripId,
    p_payer_user_id: payerUserId,
    p_amount_minor: amountMinor,
  }))
}

export async function respondToTripPayment(paymentId: string, confirm: boolean) {
  const client = requireSupabase()
  const { error } = await client.rpc('respond_to_trip_payment', {
    p_payment_id: paymentId,
    p_confirm: confirm,
  })
  if (error) throw new Error(error.message)
}
