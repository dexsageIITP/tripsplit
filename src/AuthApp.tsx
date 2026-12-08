import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import { ArrowUpRight, Compass, LoaderCircle, LockKeyhole, LogOut, Mail, Plus, Trash2, UsersRound, WalletCards } from 'lucide-react'
import AccountInfoMenu from './AccountInfoMenu'
import type { TripDashboardProps } from './App'
import type { JoinRequestRow } from './lib/database.types'
import { localDateString } from './lib/date'
import {
  addTripExpense,
  addTripStop,
  closeTrip,
  createTripPayment,
  createTrip,
  deleteTrip,
  leaveTrip,
  loadMyTrips,
  loadTripWorkspace,
  requestToJoin,
  reorderTripStops,
  reviewJoinRequest,
  respondToTripPayment,
  setTripMemberActiveUntil,
  saveUserUpiId,
  updateTripSettings,
  updateTripStop,
  deleteTripStop,
  type MyTrip,
  type TripWorkspace,
} from './lib/trips'
import { normalizeUpiId } from './lib/upi'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './auth.css'
import './demo.css'

const loadApp = () => import('./App')
const App = lazy(loadApp)
const loadDemoExperience = () => import('./DemoExperience')
const DemoExperience = lazy(loadDemoExperience)
const shortPickerDateFormatter = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', year: 'numeric' })

function prefetchApp() {
  void loadApp().catch(() => undefined)
}

interface MyJoinRequest extends JoinRequestRow {
  tripName: string
}

async function loadTripPickerData(userId: string) {
  if (!supabase) throw new Error('Supabase is not configured.')
  const [tripRows, requestRows] = await Promise.all([
    loadMyTrips(userId),
    supabase.from('trip_join_requests').select('*').eq('user_id', userId).order('requested_at', { ascending: false }),
  ])
  if (requestRows.error) throw requestRows.error

  const pendingRequests = requestRows.data ?? []
  const requestTripIds = [...new Set(pendingRequests.map((request) => request.trip_id))]
  const requestTrips = requestTripIds.length
    ? await supabase.from('trips').select('id, name').in('id', requestTripIds)
    : { data: [], error: null }
  if (requestTrips.error) throw requestTrips.error

  const tripNames = new Map((requestTrips.data ?? []).map((trip) => [trip.id, trip.name]))
  return {
    tripRows,
    requests: pendingRequests.map((request) => ({
      ...request,
      tripName: tripNames.get(request.trip_id) ?? 'Trip',
    })),
  }
}

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}

function todayString() {
  return localDateString()
}

function futureDate(days: number) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return localDateString(date)
}

export default function AuthApp() {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [startupError, setStartupError] = useState('')
  const [entryMode, setEntryMode] = useState<'home' | 'demo' | 'usage'>(() =>
    new URLSearchParams(window.location.search).has('join') ? 'usage' : 'home',
  )

  useEffect(() => {
    if (!supabase) return

    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
    })
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) setStartupError(error.message)
      setSession(data.session)
      setLoading(false)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  if (loading) return <LoadingScreen />
  if (session) return <SignedInApp key={session.user.id} session={session} />
  if (entryMode === 'demo') return <Suspense fallback={<LoadingScreen />}><DemoExperience onExit={() => setEntryMode('home')} /></Suspense>
  if (entryMode === 'usage') {
    if (startupError) return <StatusScreen title="Could Not Start TripSplit" message={startupError} onBack={() => setEntryMode('home')} />
    if (!isSupabaseConfigured || !supabase) return <SetupRequired onBack={() => setEntryMode('home')} />
    return <AuthScreen onBack={() => setEntryMode('home')} />
  }
  return <HomeScreen onDemo={() => setEntryMode('demo')} onPrefetchDemo={() => { void loadDemoExperience().catch(() => undefined) }} onUsage={() => setEntryMode('usage')} />
}

function LoadingScreen() {
  return (
    <div className="auth-page loading-page">
      <section aria-label="Loading TripSplit" aria-live="polite" className="loading-card" role="status">
        <Brand />
        <div aria-hidden="true" className="loading-route">
          <span className="loading-route-start" />
          <span className="loading-route-end" />
          <span className="loading-route-traveler"><Compass size={17} /></span>
        </div>
        <span className="loading-step">ONE MOMENT</span>
        <h1>Getting Things Ready<span className="title-period">.</span></h1>
        <p className="loading-message">Connecting your travel space.</p>
      </section>
    </div>
  )
}

function StatusScreen({ title, message, onBack }: { title: string; message: string; onBack: () => void }) {
  return <div className="auth-page"><div className="setup-card"><Brand /><button className="auth-back" onClick={onBack} type="button">← Back to Options</button><h1>{title}</h1><p className="setup-copy">{message}</p></div></div>
}

function SetupRequired({ onBack }: { onBack: () => void }) {
  return (
    <div className="auth-page">
      <section className="setup-card">
        <Brand />
        <button className="auth-back" onClick={onBack} type="button">← Back to Options</button>
        <div className="auth-eyebrow"><LockKeyhole size={14} /> PRIVATE TRIPS, TOGETHER</div>
        <h1>Connect Your Supabase Project</h1>
        <p className="setup-copy">Copy <strong>.env.example</strong> to <strong>.env.local</strong>, add your Supabase project values, and restart the dev server to enable accounts and shared trips.</p>
        <pre><code>{'VITE_SUPABASE_URL=https://your-project.supabase.co\nVITE_SUPABASE_ANON_KEY=your-public-anon-key'}</code></pre>
        <p className="setup-note">Run the SQL migration in <strong>supabase/migrations</strong> in your Supabase SQL Editor. Never put a service-role key in the website.</p>
      </section>
    </div>
  )
}

function Brand() {
  return (
    <a className="brand auth-brand" href="/" aria-label="TripSplit">
      <span className="brand-mark"><WalletCards size={21} strokeWidth={2.2} /></span>
      <span>trip<span className="brand-light">split</span></span>
    </a>
  )
}

function HomeFooter() {
  return (
    <footer className="home-footer">
      <a
        aria-label="Open TripSplit repository on GitHub"
        className="home-github-link"
        href="https://github.com/dexsageIITP/tripsplit"
        rel="noopener noreferrer"
        target="_blank"
        title="Open TripSplit repository on GitHub"
      >
        <svg aria-hidden="true" focusable="false" height="17" viewBox="0 0 24 24" width="17">
          <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.1 3.3 9.43 7.87 10.96.58.11.79-.25.79-.56v-2.08c-3.22.7-3.9-1.37-3.9-1.37-.53-1.35-1.29-1.71-1.29-1.71-1.05-.72.08-.71.08-.71 1.16.08 1.77 1.19 1.77 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.26.73-1.55-2.57-.29-5.27-1.29-5.27-5.73 0-1.27.45-2.31 1.19-3.13-.12-.29-.52-1.48.11-3.08 0 0 .97-.31 3.17 1.19a11 11 0 0 1 5.78 0c2.2-1.5 3.17-1.19 3.17-1.19.63 1.6.23 2.79.11 3.08.74.82 1.19 1.86 1.19 3.13 0 4.45-2.71 5.44-5.29 5.72.42.37.79 1.09.79 2.2v3.25c0 .31.21.67.8.56A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5z" fill="currentColor" />
        </svg>
        <span>View on GitHub</span>
      </a>
    </footer>
  )
}

function HomeScreen({ onDemo, onPrefetchDemo, onUsage }: { onDemo: () => void; onPrefetchDemo: () => void; onUsage: () => void }) {
  return (
    <div className="auth-page home-page">
      <section className="home-card">
        <Brand />
        <div className="auth-eyebrow"><Compass size={14} /> YOUR ADVENTURE, AT A GLANCE</div>
        <h1>Travel Together<span className="title-period">.</span><br />Settle Simply<span className="title-period">.</span></h1>
        <p className="home-subtitle">Choose how you’d like to explore TripSplit.</p>
        <div className="mode-choice-grid">
          <button className="mode-choice demo-choice" onClick={onDemo} onFocus={onPrefetchDemo} onPointerEnter={onPrefetchDemo} type="button">
            <span className="mode-choice-icon"><Compass size={21} /></span>
            <span className="mode-choice-copy">
              <strong>Demonstration Mode</strong>
              <small>Explore a sample Rajasthan trip and Day 6 summary. No account needed; sample edits are disabled and payment actions are simulated.</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
          <button className="mode-choice usage-choice" onClick={onUsage} type="button">
            <span className="mode-choice-icon"><UsersRound size={21} /></span>
            <span className="mode-choice-copy">
              <strong>Usage Mode</strong>
              <small>Sign in or create an account to manage your own trips and expenses.</small>
            </span>
            <ArrowUpRight size={18} />
          </button>
        </div>
      </section>
      <HomeFooter />
    </div>
  )
}

function AuthScreen({ onBack }: { onBack: () => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [upiId, setUpiId] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { full_name: name.trim(), upi_id: normalizeUpiId(upiId) },
            emailRedirectTo: window.location.href,
          },
        })
        if (signUpError) throw signUpError
        if (!data.session) setNotice('Check your email to confirm your account, then come back here to sign in.')
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
        if (signInError) throw signInError
      }
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  async function signInWithGoogle() {
    if (!supabase) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { error: signInError } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}${window.location.search}` },
      })
      if (signInError) throw signInError
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-page">
      <section className="auth-card">
        <Brand />
        <button className="auth-back" onClick={onBack} type="button">← Back to Options</button>
        <div className="auth-eyebrow"><Compass size={14} /> YOUR ADVENTURE, AT A GLANCE</div>
        <h1>{mode === 'login' ? 'Welcome Back' : 'Make Room for More'}<span className="title-period">.</span></h1>
        <p className="auth-subtitle">{mode === 'login' ? 'Sign in to pick up where your crew left off.' : 'Create an account to start sharing trips.'}</p>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button
          className="auth-google-button"
          disabled={busy}
          onClick={() => void signInWithGoogle()}
          type="button"
        >
          {busy ? <LoaderCircle className="spin" size={17} /> : null}
          {!busy && <span aria-hidden="true" className="google-mark">G</span>}
          Continue with Google
        </button>
        <div className="auth-divider"><span>or use email</span></div>
        <form className="auth-form" onSubmit={(event) => void submit(event)}>
          {mode === 'signup' && (
            <label className="auth-field"><span>Your Name</span><input autoComplete="name" minLength={2} onChange={(event) => setName(event.target.value)} placeholder="e.g. Aman Verma" required value={name} /></label>
          )}
          {mode === 'signup' && (
            <>
              <label className="auth-field"><span>UPI ID <small>(Optional)</small></span><input autoCapitalize="none" autoComplete="off" maxLength={255} onChange={(event) => setUpiId(event.target.value)} placeholder="name@bank" spellCheck={false} value={upiId} /></label>
              <p className="auth-field-note">Shared with your trip members so they can pay you. Never enter your UPI PIN on this website.</p>
            </>
          )}
          <label className="auth-field"><span>Email Address</span><span className="auth-input-wrap"><Mail size={16} /><input autoComplete="email" onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" required type="email" value={email} /></span></label>
          <label className="auth-field"><span>Password</span><span className="auth-input-wrap"><LockKeyhole size={16} /><input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} minLength={8} onChange={(event) => setPassword(event.target.value)} placeholder="At Least 8 Characters" required type="password" value={password} /></span></label>
          {notice && <p className="auth-notice" role="status">{notice}</p>}
          <button className="auth-submit" disabled={busy} type="submit">
            {busy && <LoaderCircle className="auth-submit-spinner spin" size={16} />}
            <span className="auth-submit-label">{busy ? (mode === 'login' ? 'Signing In…' : 'Creating Account…') : mode === 'login' ? 'Sign In' : 'Create Account'}</span>
            <ArrowUpRight className="auth-submit-arrow" size={16} />
          </button>
        </form>
        <p className="auth-switch">
          {mode === 'login' ? 'New to TripSplit?' : 'Already have an account?'}
          <button onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(''); setNotice('') }} type="button">{mode === 'login' ? 'Create Account' : 'Sign In'}</button>
        </p>
      </section>
    </div>
  )
}

function SignedInApp({ session }: { session: Session }) {
  const [trips, setTrips] = useState<MyTrip[]>([])
  const [requests, setRequests] = useState<MyJoinRequest[]>([])
  const [selectedTripId, setSelectedTripId] = useState('')
  const [workspace, setWorkspace] = useState<TripWorkspace | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const workspaceRequestId = useRef(0)
  const realtimeRefreshTimer = useRef<number | null>(null)
  const user = session.user

  const refreshTrips = useCallback(async () => {
    if (!supabase) return
    try {
      const { tripRows, requests: nextRequests } = await loadTripPickerData(user.id)
      if (tripRows.length > 0) prefetchApp()
      setTrips(tripRows)
      setRequests(nextRequests)
      if (selectedTripId && !tripRows.some((trip) => trip.id === selectedTripId)) {
        workspaceRequestId.current += 1
        setSelectedTripId('')
        setWorkspace(null)
      }
      setError('')
    } catch (caught) {
      setError(messageFrom(caught))
    } finally {
      setLoading(false)
    }
  }, [selectedTripId, user.id])

  const refreshWorkspace = useCallback(async () => {
    if (!selectedTripId) return
    const requestId = ++workspaceRequestId.current
    setRefreshing(true)
    try {
      const nextWorkspace = await loadTripWorkspace(selectedTripId)
      if (requestId !== workspaceRequestId.current) return
      setWorkspace(nextWorkspace)
      setError('')
    } catch (caught) {
      if (requestId !== workspaceRequestId.current) return
      setError(messageFrom(caught))
      setWorkspace(null)
    } finally {
      if (requestId === workspaceRequestId.current) {
        setRefreshing(false)
        setLoading(false)
      }
    }
  }, [selectedTripId])

  useEffect(() => {
    let active = true
    void loadTripPickerData(user.id).then(({ tripRows, requests: nextRequests }) => {
      if (!active) return
      if (tripRows.length > 0) prefetchApp()
      setTrips(tripRows)
      setRequests(nextRequests)
      if (selectedTripId && !tripRows.some((trip) => trip.id === selectedTripId)) {
        workspaceRequestId.current += 1
        setSelectedTripId('')
        setWorkspace(null)
      }
      setError('')
    }).catch((caught: unknown) => {
      if (active) setError(messageFrom(caught))
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [selectedTripId, user.id])

  useEffect(() => {
    if (!supabase || !selectedTripId) return
    const scheduleWorkspaceRefresh = () => {
      if (realtimeRefreshTimer.current !== null) window.clearTimeout(realtimeRefreshTimer.current)
      realtimeRefreshTimer.current = window.setTimeout(() => {
        realtimeRefreshTimer.current = null
        void refreshWorkspace()
      }, 140)
    }
    const channel = supabase
      .channel(`trip-workspace-${selectedTripId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trips', filter: `id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members', filter: `trip_id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_join_requests', filter: `trip_id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_stops', filter: `trip_id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_expenses', filter: `trip_id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_payments', filter: `trip_id=eq.${selectedTripId}` }, scheduleWorkspaceRefresh)
      .subscribe()
    return () => {
      if (realtimeRefreshTimer.current !== null) {
        window.clearTimeout(realtimeRefreshTimer.current)
        realtimeRefreshTimer.current = null
      }
      void supabase?.removeChannel(channel)
    }
  }, [refreshWorkspace, selectedTripId])

  useEffect(() => {
    if (!supabase) return
    const channel = supabase
      .channel(`trip-membership-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_members', filter: `user_id=eq.${user.id}` }, () => {
        void refreshTrips()
      })
      .subscribe()
    return () => { void supabase?.removeChannel(channel) }
  }, [refreshTrips, user.id])

  async function handleSignOut() {
    if (!supabase) throw new Error('Supabase is not configured.')
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) throw signOutError
  }

  async function handleCreateTrip(name: string, origin: string, destination: string, startsOn: string, endsOn: string, currency: string) {
    const id = await createTrip(name, origin, destination, startsOn, endsOn, currency)
    setNotice('Trip created. Share its group code from the People tab.')
    await refreshTrips()
    await selectTrip(id)
  }

  async function handleJoin(code: string) {
    await requestToJoin(code)
    setNotice('Request sent. An admin must approve it. If you are rejoining, your existing trip history stays saved.')
    await refreshTrips()
  }

  async function handleLeaveTrip() {
    if (!workspace) return
    await leaveTrip(workspace.trip.id)
    workspaceRequestId.current += 1
    setWorkspace(null)
    setSelectedTripId('')
    setError('')
    setNotice('You left the trip. Your history is saved. Use its group code to request to rejoin.')
    await refreshTrips()
  }

  async function handleDeleteTrip(tripId: string) {
    await deleteTrip(tripId)
    await refreshTrips()
    setNotice('Trip deleted. Its members, stops, expenses, and join requests were also removed.')
  }

  async function handleAddExpense(expense: Parameters<TripDashboardProps['onAddExpense']>[0]) {
    await addTripExpense(workspace!.trip.id, {
      p_title: expense.title,
      p_amount_minor: expense.amountMinor,
      p_paid_by_user_id: expense.paidBy,
      p_spent_on: expense.spentOn,
      p_category: expense.category,
      p_splits: expense.splits.map((split) => ({ user_id: split.memberId, share_minor: split.shareMinor })),
      p_is_fixed: expense.isFixed,
      p_split_type: expense.splitType,
    })
    await refreshWorkspace()
  }

  async function handleAddStop(stop: Parameters<TripDashboardProps['onAddStop']>[0]) {
    await addTripStop(workspace!.trip.id, {
      p_before_stop_id: stop.beforeStopId,
      p_city: stop.city,
      p_detail: stop.detail,
      p_arrival_at: stop.arrivalAt,
      p_departure_at: stop.departureAt,
      p_stay_duration: stop.stayDuration,
      p_travel_mode: stop.travelMode,
      p_latitude: stop.latitude,
      p_longitude: stop.longitude,
    })
    await refreshWorkspace()
  }

  async function handleUpdateTripSettings(settings: Parameters<TripDashboardProps['onUpdateTripSettings']>[0]) {
    await updateTripSettings(workspace!.trip.id, {
      p_name: settings.name,
      p_origin: settings.origin,
      p_destination: settings.destination,
      p_starts_on: settings.startsOn,
      p_ends_on: settings.endsOn,
      p_currency: settings.currency,
    })
    await Promise.all([refreshWorkspace(), refreshTrips()])
  }

  async function handleUpdateTripStop(stopId: string, stop: Parameters<TripDashboardProps['onUpdateTripStop']>[1]) {
    await updateTripStop(stopId, {
      p_city: stop.city,
      p_detail: stop.detail,
      p_arrival_at: stop.arrivalAt,
      p_departure_at: stop.departureAt,
      p_stay_duration: stop.stayDuration,
      p_travel_mode: stop.travelMode,
      p_latitude: stop.latitude,
      p_longitude: stop.longitude,
    })
    await refreshWorkspace()
  }

  async function handleDeleteTripStop(stopId: string) {
    await deleteTripStop(stopId)
    await refreshWorkspace()
  }

  async function handleReorderTripStops(stopIds: string[]) {
    await reorderTripStops(workspace!.trip.id, stopIds)
    await refreshWorkspace()
  }

  async function handleSetMemberActiveUntil(memberId: string, activeUntil: string | null) {
    await setTripMemberActiveUntil(workspace!.trip.id, memberId, activeUntil)
    await Promise.all([refreshWorkspace(), refreshTrips()])
  }

  async function handleCloseTrip() {
    await closeTrip(workspace!.trip.id)
    await Promise.all([refreshWorkspace(), refreshTrips()])
  }

  async function handleReportPayment(payeeUserId: string, amountMinor: number) {
    await createTripPayment(workspace!.trip.id, payeeUserId, amountMinor)
    await refreshWorkspace()
  }

  async function handleRespondToPayment(paymentId: string, confirm: boolean) {
    await respondToTripPayment(paymentId, confirm)
    await refreshWorkspace()
  }

  async function handleReviewRequest(requestId: string, approve: boolean) {
    await reviewJoinRequest(requestId, approve)
    await Promise.all([refreshWorkspace(), refreshTrips()])
  }

  async function handleUpdateUpiId(upiId: string | null) {
    await saveUserUpiId(user.id, upiId)
    await refreshWorkspace()
  }

  function changeTrip() {
    workspaceRequestId.current += 1
    setWorkspace(null)
    setSelectedTripId('')
    setNotice('')
  }

  async function selectTrip(tripId: string) {
    const requestId = ++workspaceRequestId.current
    setWorkspace(null)
    setSelectedTripId(tripId)
    setLoading(true)
    setError('')
    try {
      const nextWorkspace = await loadTripWorkspace(tripId)
      if (requestId === workspaceRequestId.current) setWorkspace(nextWorkspace)
    } catch (caught) {
      if (requestId === workspaceRequestId.current) setError(messageFrom(caught))
    } finally {
      if (requestId === workspaceRequestId.current) setLoading(false)
    }
  }

  if (selectedTripId && error && !workspace) {
    return (
      <div className="auth-page">
        <section className="setup-card">
          <Brand />
          <h1>Could Not Load This Trip</h1>
          <p className="setup-copy">{error}</p>
          <div className="trip-error-actions">
            <button className="primary-button" onClick={() => void refreshWorkspace()} type="button">Try Again</button>
            <button className="text-button" onClick={changeTrip} type="button">Back to Trips</button>
          </div>
        </section>
      </div>
    )
  }
  if ((loading && trips.length === 0 && !workspace) || (selectedTripId && !workspace)) return <LoadingScreen />
  if (workspace) {
    return (
      <Suspense fallback={<LoadingScreen />}>
        <App
          key={`${workspace.trip.id}-${workspace.trip.status}`}
          user={user}
          workspace={workspace}
          onChangeTrip={changeTrip}
          onLeaveTrip={handleLeaveTrip}
          onSignOut={handleSignOut}
          onRefresh={refreshWorkspace}
          onAddExpense={handleAddExpense}
          onAddStop={handleAddStop}
          onReportPayment={handleReportPayment}
          onRespondToPayment={handleRespondToPayment}
          onUpdateUpiId={handleUpdateUpiId}
          onReviewRequest={handleReviewRequest}
          onUpdateTripSettings={handleUpdateTripSettings}
          onUpdateTripStop={handleUpdateTripStop}
          onDeleteTripStop={handleDeleteTripStop}
          onReorderTripStops={handleReorderTripStops}
          onSetMemberActiveUntil={handleSetMemberActiveUntil}
          onCloseTrip={handleCloseTrip}
          refreshing={refreshing}
        />
      </Suspense>
    )
  }
  return (
    <TripPicker
      userName={user.user_metadata.full_name || user.email || 'Traveler'}
      userEmail={user.email}
      trips={trips}
      requests={requests}
      error={error}
      notice={notice}
      onSelect={(tripId) => { void selectTrip(tripId) }}
      onCreateTrip={handleCreateTrip}
      onDeleteTrip={handleDeleteTrip}
      onJoin={handleJoin}
      onSignOut={() => { void handleSignOut().catch((caught: unknown) => setError(messageFrom(caught))) }}
      onRefresh={() => void refreshTrips()}
    />
  )
}

function TripPicker({
  userName,
  userEmail,
  trips,
  requests,
  error,
  notice,
  onSelect,
  onCreateTrip,
  onDeleteTrip,
  onJoin,
  onSignOut,
  onRefresh,
}: {
  userName: string
  userEmail: string | null | undefined
  trips: MyTrip[]
  requests: MyJoinRequest[]
  error: string
  notice: string
  onSelect: (tripId: string) => void
  onCreateTrip: (name: string, origin: string, destination: string, startsOn: string, endsOn: string, currency: string) => Promise<void>
  onDeleteTrip: (tripId: string) => Promise<void>
  onJoin: (code: string) => Promise<void>
  onSignOut: () => void
  onRefresh: () => void
}) {
  const [name, setName] = useState('')
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [currency, setCurrency] = useState('INR')
  const [startsOn, setStartsOn] = useState(todayString())
  const [endsOn, setEndsOn] = useState(futureDate(3))
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('join')?.toUpperCase() ?? '')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState('')

  async function runAction(action: () => Promise<void>) {
    setBusy(true)
    setFormError('')
    try {
      await action()
    } catch (caught) {
      setFormError(messageFrom(caught))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="picker-page">
      <header className="picker-topbar">
        <Brand />
        <div>
          <span>Hi, {userName}</span>
          <AccountInfoMenu email={userEmail} name={userName} />
          <button className="signout-button" onClick={onSignOut} type="button"><LogOut size={15} /> Sign Out</button>
        </div>
      </header>
      <main className="picker-content">
        <div className="auth-eyebrow"><Compass size={14} /> TRAVEL TOGETHER, SETTLE SIMPLY</div>
        <h1>Your Trips<span className="title-period">.</span></h1>
        <p className="auth-subtitle">Create a trip or join a crew with their group code.</p>
        {error && <p className="form-error picker-message" role="alert">{error}<button onClick={onRefresh} type="button">Retry</button></p>}
        {notice && <p className="auth-notice picker-message" role="status">{notice}</p>}
        {trips.length > 0 && (
          <section className="my-trips">
            {trips.map((trip) => (
              <div className="trip-choice-row" key={trip.id}>
                <button className="trip-choice" onClick={() => onSelect(trip.id)} type="button">
                  <span className="trip-choice-icon"><Compass size={19} /></span>
                  <span><strong>{trip.name}</strong><small>{trip.origin || 'Origin not set'} → {trip.destination || 'Destination not set'} · {shortPickerDate(trip.starts_on)} - {shortPickerDate(trip.ends_on)} · {trip.currency}{trip.status === 'closed' ? ' · Closed' : ''}</small></span>
                  <ArrowUpRight size={17} />
                </button>
                {trip.is_admin && (
                  <button
                    aria-label={`Delete ${trip.name}`}
                    className="trip-delete-button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Permanently delete "${trip.name}" and its shared data? This cannot be undone.`)) {
                        void runAction(async () => onDeleteTrip(trip.id))
                      }
                    }}
                    title="Delete Trip"
                    type="button"
                  >
                    <Trash2 size={17} />
                  </button>
                )}
              </div>
            ))}
          </section>
        )}
        {requests.length > 0 && (
          <section className="my-requests">
            <h2>Join Requests</h2>
            {requests.map((request) => <div className="my-request-row" key={request.id}><span>{request.tripName}</span><strong className={`request-status ${request.status}`}>{request.status}</strong></div>)}
          </section>
        )}
        <div className="picker-grid">
          <form className="picker-card" onSubmit={(event) => {
            event.preventDefault()
            void runAction(async () => onCreateTrip(name, origin, destination, startsOn, endsOn, currency))
          }}>
            <div className="picker-card-icon"><Plus size={18} /></div>
            <h2>Create a Trip</h2>
            <p>You’ll be the admin and can approve people joining with your group code.</p>
            <label className="auth-field"><span>Trip Name</span><input maxLength={80} minLength={2} onChange={(event) => setName(event.target.value)} placeholder="e.g. Rajasthan Trip" required value={name} /></label>
            <div className="form-two-col">
              <label className="auth-field"><span>Origin</span><input maxLength={100} onChange={(event) => setOrigin(event.target.value)} placeholder="e.g. Delhi" required value={origin} /></label>
              <label className="auth-field"><span>Destination</span><input maxLength={100} onChange={(event) => setDestination(event.target.value)} placeholder="e.g. Udaipur" required value={destination} /></label>
            </div>
            <div className="form-two-col">
              <label className="auth-field"><span>Starts</span><input onChange={(event) => setStartsOn(event.target.value)} required type="date" value={startsOn} /></label>
              <label className="auth-field"><span>Ends</span><input min={startsOn} onChange={(event) => setEndsOn(event.target.value)} required type="date" value={endsOn} /></label>
            </div>
            <label className="auth-field"><span>Base Currency</span><select onChange={(event) => setCurrency(event.target.value)} value={currency}><option value="INR">INR · Indian Rupee</option><option value="USD">USD · US Dollar</option><option value="EUR">EUR · Euro</option><option value="GBP">GBP · British Pound</option><option value="CAD">CAD · Canadian Dollar</option><option value="AUD">AUD · Australian Dollar</option></select></label>
            <button className="picker-submit" disabled={busy} type="submit">
              <span className="picker-submit-label"><Plus size={16} /><span>{busy ? 'Creating…' : 'Create Trip'}</span></span>
              <ArrowUpRight className="picker-submit-arrow" size={16} />
            </button>
          </form>
          <form className="picker-card" onSubmit={(event) => {
            event.preventDefault()
            void runAction(async () => onJoin(code.trim()))
          }}>
            <div className="picker-card-icon join"><UsersRound size={18} /></div>
            <h2>Join a Trip</h2>
            <p>Enter the group code shared by a trip member. An admin must approve your request.</p>
            <label className="auth-field"><span>Group Code</span><input autoCapitalize="characters" maxLength={10} minLength={6} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="e.g. 4F8A21C0DD" required value={code} /></label>
            <button className="picker-submit" disabled={busy} type="submit">
              <span className="picker-submit-label"><UsersRound size={16} /><span>{busy ? 'Sending…' : 'Request to Join'}</span></span>
              <ArrowUpRight className="picker-submit-arrow" size={16} />
            </button>
          </form>
        </div>
        {formError && <p className="form-error picker-message" role="alert">{formError}</p>}
      </main>
    </div>
  )
}

function shortPickerDate(date: string) {
  return shortPickerDateFormatter.format(new Date(`${date}T12:00:00`))
}
