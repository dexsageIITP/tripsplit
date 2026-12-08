import { lazy, Suspense, useMemo, useState, type FormEvent } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Compass,
  CreditCard,
  Copy,
  CopyCheck,
  LogOut,
  MapPin,
  Plus,
  ReceiptText,
  RefreshCw,
  Route,
  Sparkles,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react'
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
  type Transfer,
} from './lib/money'
import { findPendingTripPayment } from './lib/payment-status'
import type { RouteStop } from './lib/map-types'
import { localDateString } from './lib/date'
import { normalizeUpiId } from './lib/upi'
import type { TripPayment, TripWorkspace } from './lib/trips'
import AccountInfoMenu from './AccountInfoMenu'
import './App.css'

const loadTripMap = () => import('./TripMap')
const RouteMap = lazy(() => loadTripMap().then(({ RouteMap: Component }) => ({ default: Component })))
const StopLocationMap = lazy(() => loadTripMap().then(({ StopLocationMap: Component }) => ({ default: Component })))

function prefetchTripMap() {
  void loadTripMap().catch(() => undefined)
}

type Tab = 'expenses' | 'route' | 'balances' | 'people'
type Category = 'Stay' | 'Food' | 'Transport' | 'Activities' | 'Shopping' | 'Other'

export interface DashboardUser {
  id: string
  email?: string | null
  user_metadata?: { full_name?: string }
}

interface Member {
  id: string
  name: string
  initials: string
  role: 'Admin' | 'Member'
  joinedAt: string
  activeFrom: string
  activeUntil: string | null
  leftAt: string | null
  lastLeftAt: string | null
  color: string
  upiId: string | null
}

type Expense = Omit<ExpenseLite, 'category'> & {
  title: string
  category: Category
  isFixed: boolean
  splitType: 'equal' | 'exact'
}

const navigation: { id: Tab; label: string; icon: typeof ReceiptText }[] = [
  { id: 'expenses', label: 'Expenses', icon: ReceiptText },
  { id: 'route', label: 'Route', icon: Route },
  { id: 'balances', label: 'Balances', icon: WalletCards },
  { id: 'people', label: 'People', icon: UsersRound },
]

const categoryIcon: Record<Category, string> = {
  Stay: '🏨',
  Food: '🍜',
  Transport: '🚕',
  Activities: '🎟️',
  Shopping: '🛍️',
  Other: '🧾',
}

const defaultMapCenter: [number, number] = [20.5937, 78.9629]
const routeDateTimeFormatter = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' })
const shortDateFormatter = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const memberDateFormatter = new Intl.DateTimeFormat('en', { dateStyle: 'medium' })

function shortDate(date: string) {
  const [, month, day] = date.split('-')
  return shortDateFormatter.format(
    new Date(Number(date.slice(0, 4)), Number(month) - 1, Number(day), 12),
  )
}

function dateFromTimestamp(timestamp: string) {
  return memberDateFormatter.format(new Date(timestamp))
}

function usePropSyncedState<Value>(source: Value) {
  const [draft, setDraft] = useState(() => ({ source, value: source }))
  const value = Object.is(draft.source, source) ? draft.value : source
  const update = (next: Value) => setDraft({ source, value: next })
  return [value, update] as const
}

function signedMoney(value: number, currency: string) {
  if (value === 0) return formatMoney(0, currency)
  return `${value > 0 ? '+' : '−'}${formatMoney(Math.abs(value), currency)}`
}

function tripDays(startsOn: string, endsOn: string) {
  const start = new Date(`${startsOn}T00:00:00Z`).getTime()
  const end = new Date(`${endsOn}T00:00:00Z`).getTime()
  return Math.floor((end - start) / 86_400_000) + 1
}

function validCoordinatePair(latitude: string, longitude: string): [number, number] | null {
  if (!latitude.trim() || !longitude.trim()) return null
  const lat = Number(latitude)
  const lng = Number(longitude)
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    return null
  }
  return [lat, lng]
}

export interface TripDashboardProps {
  user: DashboardUser
  workspace: TripWorkspace
  onChangeTrip: () => void
  onLeaveTrip: () => Promise<void>
  onSignOut: () => Promise<void>
  onRefresh: () => Promise<void>
  onAddExpense: (expense: Omit<Expense, 'id'>) => Promise<void>
  onAddStop: (stop: {
    beforeStopId: string | null
    city: string
    detail: string
    arrivalAt: string | null
    departureAt: string | null
    stayDuration: string
    travelMode: string
    latitude: number | null
    longitude: number | null
  }) => Promise<void>
  onUpdateTripSettings: (settings: {
    name: string
    origin: string
    destination: string
    startsOn: string
    endsOn: string
    currency: string
  }) => Promise<void>
  onUpdateTripStop: (stopId: string, stop: {
    city: string
    detail: string
    arrivalAt: string | null
    departureAt: string | null
    stayDuration: string
    travelMode: string
    latitude: number | null
    longitude: number | null
  }) => Promise<void>
  onDeleteTripStop: (stopId: string) => Promise<void>
  onReorderTripStops: (stopIds: string[]) => Promise<void>
  onSetMemberActiveUntil: (userId: string, activeUntil: string | null) => Promise<void>
  onCloseTrip: () => Promise<void>
  onUpdateUpiId: (upiId: string | null) => Promise<void>
  onReportPayment: (payeeUserId: string, amountMinor: number) => Promise<void>
  onRespondToPayment: (paymentId: string, confirm: boolean) => Promise<void>
  onReviewRequest: (requestId: string, approve: boolean) => Promise<void>
  refreshing: boolean
  demoMode?: boolean
  onExitDemo?: () => void
  onShowDemoSummary?: () => void
}

function App({
  user,
  workspace,
  onChangeTrip,
  onLeaveTrip,
  onSignOut,
  onRefresh,
  onAddExpense,
  onAddStop,
  onUpdateUpiId,
  onReportPayment,
  onRespondToPayment,
  onReviewRequest,
  onUpdateTripSettings,
  onUpdateTripStop,
  onDeleteTripStop,
  onReorderTripStops,
  onSetMemberActiveUntil,
  onCloseTrip,
  refreshing,
  demoMode = false,
  onExitDemo,
  onShowDemoSummary,
}: TripDashboardProps) {
  const [activeTab, setActiveTab] = useState<Tab>(workspace.trip.status === 'closed' ? 'balances' : 'expenses')
  const [isExpenseOpen, setExpenseOpen] = useState(false)
  const [expenseError, setExpenseError] = useState('')
  const [amount, setAmount] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<Category>('Food')
  const [splitMode, setSplitMode] = useState<'equal' | 'exact'>('equal')
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>([])
  const [exactShares, setExactShares] = useState<Record<string, string>>({})
  const [isFixed, setIsFixed] = useState(false)
  const [spentOn, setSpentOn] = useState(workspace.trip.starts_on)
  const [paidBy, setPaidBy] = useState(user.id)
  const [dashboardError, setDashboardError] = useState('')
  const [demoPayments, setDemoPayments] = useState<TripPayment[]>([])
  const currency = workspace.trip.currency
  const members = useMemo<Member[]>(() => workspace.members.map((member) => ({
    id: member.user_id,
    name: member.name,
    initials: member.initials,
    role: member.role === 'admin' ? 'Admin' : 'Member',
    joinedAt: member.joined_at,
    activeFrom: member.active_from,
    activeUntil: member.active_until,
    leftAt: member.left_at,
    lastLeftAt: member.last_left_at,
    color: member.color,
    upiId: member.upi_id,
  })), [workspace.members])
  const stops = useMemo(() => workspace.stops.map((stop) => ({
    id: stop.id,
    kind: stop.kind,
    city: stop.city,
    detail: stop.detail,
    date: stop.arrival_at ? shortDate(stop.arrival_at.slice(0, 10)) : stop.visit_date,
    arrivalAt: stop.arrival_at,
    departureAt: stop.departure_at,
    mode: stop.travel_mode,
    duration: stop.stay_duration,
    icon: stop.icon,
    coordinates: stop.coordinates,
  })), [workspace.stops])
  const expenses = useMemo<Expense[]>(() => workspace.expenses.map((expense) => ({
    id: expense.id,
    title: expense.title,
    amountMinor: expense.amount_minor,
    paidBy: expense.paid_by_user_id,
    spentOn: expense.spent_on,
    category: expense.category as Category,
    splits: expense.splits,
    isFixed: expense.is_fixed,
    splitType: expense.split_type,
  })), [workspace.expenses])
  const activePayments = useMemo(
    () => demoMode ? [...workspace.payments, ...demoPayments] : workspace.payments,
    [demoMode, demoPayments, workspace.payments],
  )
  const memberWindows = useMemo(
    () => members.map(({ id, activeFrom, activeUntil }) => ({ id, activeFrom, activeUntil })),
    [members],
  )
  const memberIds = useMemo(() => members.map((member) => member.id), [members])
  const expenseBalances = useMemo(() => computeBalances(memberIds, expenses), [expenses, memberIds])
  const paymentRows = useMemo(() => activePayments.map((payment) => ({
      payerId: payment.payer_user_id,
      payeeId: payment.payee_user_id,
      amountMinor: payment.amount_minor,
      status: payment.status,
    })), [activePayments])
  const balances = useMemo(() => ({
    ...expenseBalances,
    net: applyConfirmedPayments(expenseBalances.net, paymentRows),
  }), [expenseBalances, paymentRows])
  const transfers = useMemo(() => simplifyDebts(balances.net), [balances.net])
  const totalSpent = useMemo(() => expenses.reduce((sum, expense) => sum + expense.amountMinor, 0), [expenses])
  const currentBalance = balances.net[user.id] ?? 0
  const eligibleOnDate = useMemo(() => eligibleIds(memberWindows, spentOn), [memberWindows, spentOn])
  const eligibleMemberIds = useMemo(() => new Set(eligibleOnDate), [eligibleOnDate])
  const isAdmin = useMemo(
    () => members.some((member) => member.id === user.id && member.role === 'Admin'),
    [members, user.id],
  )

  function simulateDemoPayment(transfer: Transfer) {
    const now = new Date().toISOString()
    setDemoPayments((current) => [...current, {
      id: `demo-payment-${crypto.randomUUID()}`,
      trip_id: workspace.trip.id,
      payer_user_id: transfer.from,
      payee_user_id: transfer.to,
      amount_minor: transfer.amountMinor,
      status: 'confirmed',
      created_at: now,
      responded_at: now,
    }])
  }

  function respondToPayment(paymentId: string, confirm: boolean) {
    if (demoMode) {
      const respondedAt = new Date().toISOString()
      setDemoPayments((current) => current.map((payment) => payment.id === paymentId
        ? { ...payment, status: confirm ? 'confirmed' : 'declined', responded_at: respondedAt }
        : payment))
      return Promise.resolve()
    }
    return onRespondToPayment(paymentId, confirm)
  }

  function openExpenseForm() {
    setExpenseError('')
    setAmount('')
    setTitle('')
    setCategory('Food')
    setSpentOn(workspace.trip.starts_on)
    const eligible = eligibleIds(memberWindows, workspace.trip.starts_on)
    setSelectedMemberIds(eligible)
    setExactShares({})
    setSplitMode('equal')
    setIsFixed(false)
    setPaidBy(user.id)
    setExpenseOpen(true)
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amountMinor = parseMoney(amount)
    if (amountMinor === null || amountMinor <= 0) {
      setExpenseError(`Enter an amount greater than 0.00 ${currency} (up to 2 decimal places).`)
      return
    }

    const participantIds = selectedMemberIds
    if (participantIds.length === 0) {
      setExpenseError('Select at least one person to include in this expense.')
      return
    }
    if (!members.some((member) => member.id === paidBy) || (!isAdmin && !eligibleMemberIds.has(paidBy))) {
      setExpenseError('Select a payer who was part of the trip on this date.')
      return
    }

    try {
      const shares = splitMode === 'equal'
        ? splitEqual(amountMinor, participantIds, crypto.randomUUID())
        : Object.fromEntries(participantIds.map((memberId) => {
          const shareMinor = parseMoney(exactShares[memberId] ?? '')
          if (shareMinor === null) throw new Error(`Enter a valid amount for ${members.find((member) => member.id === memberId)?.name ?? 'each selected person'}.`)
          return [memberId, shareMinor]
        }))
      if (!checkExact(amountMinor, shares).ok) {
        setExpenseError('Exact shares must add up to the expense total.')
        return
      }
      const expense: Omit<Expense, 'id'> = {
        title: title.trim() || category,
        amountMinor,
        paidBy,
        spentOn,
        category,
        splits: Object.entries(shares).map(([memberId, shareMinor]) => ({ memberId, shareMinor })),
        splitType: splitMode,
        isFixed,
      }
      await onAddExpense(expense)
      setExpenseError('')
      setExpenseOpen(false)
      setDashboardError('')
    } catch (error) {
      setExpenseError(error instanceof Error ? error.message : 'Could not add this expense.')
    }
  }

  const pageHeading = {
    expenses: 'Trip Expenses',
    route: 'Your Route',
    balances: 'Settle Up',
    people: 'Your Travel Crew',
  }[activeTab]
  const currentUser = members.find((member) => member.id === user.id)
  const nextStop = stops[1] ?? stops[0]

  function selectTab(tab: Tab) {
    if (tab === 'route') prefetchTripMap()
    setActiveTab(tab)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="/" aria-label="TripSplit home">
          <span className="brand-mark"><WalletCards size={21} strokeWidth={2.2} /></span>
          <span>trip<span className="brand-light">split</span></span>
        </a>

        <div className="workspace-label">YOUR TRIP</div>
        <button className="trip-switcher" onClick={onChangeTrip} type="button" aria-label="Change trip">
          <span className="trip-thumb">{workspace.trip.name.slice(0, 2).toUpperCase()}</span>
          <span className="trip-switcher-copy">
            <strong>{workspace.trip.name}</strong>
            <small>{shortDate(workspace.trip.starts_on)} - {shortDate(workspace.trip.ends_on)}</small>
          </span>
          <ChevronDown size={16} />
        </button>

        <nav className="side-nav" aria-label="Trip sections">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              className={`nav-item ${activeTab === id ? 'active' : ''}`}
              key={id}
              onClick={() => selectTab(id)}
              onFocus={() => { if (id === 'route') prefetchTripMap() }}
              onPointerEnter={() => { if (id === 'route') prefetchTripMap() }}
              type="button"
            >
              <Icon size={19} strokeWidth={1.9} />
              <span>{label}</span>
              {id === 'people' && <span className="nav-count">{members.length}</span>}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="invite-card">
            <div className="invite-icon"><UsersRound size={17} /></div>
            <strong>Good Trips Are Shared</strong>
            <p>Bring your crew together and keep every rupee in sync.</p>
            <button type="button" onClick={() => setActiveTab('people')}>View Your Crew <ArrowUpRight size={14} /></button>
          </div>
          <div className="profile">
            <span className={`avatar ${currentUser?.color ?? 'violet'}`}>{currentUser?.initials ?? 'ME'}</span>
            <span><strong>{currentUser?.name ?? user.email}</strong><small>{isAdmin ? 'Trip admin' : 'Trip member'}</small></span>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><button className="breadcrumb-link" onClick={onChangeTrip} type="button">My Trips</button><span className="crumb-slash">/</span><strong>{workspace.trip.name}</strong></div>
          <div className="top-actions">
            {demoMode
              ? <span className="demo-status">Public demo · sample data</span>
              : <><span className="live-status"><span /> Shared trip · synced</span><button className="icon-button" disabled={refreshing} type="button" aria-label="Refresh trip" onClick={() => void onRefresh()}><RefreshCw size={17} /></button></>}
            <AccountInfoMenu
              email={user.email}
              name={currentUser?.name ?? user.user_metadata?.full_name ?? 'Traveler'}
              role={isAdmin ? 'Trip admin' : 'Trip member'}
              upiId={currentUser?.upiId}
            />
            {demoMode ? (
              <>
                <button className="demo-top-action" onClick={onShowDemoSummary} type="button">Day 6 Summary <ArrowUpRight size={14} /></button>
                <button className="demo-top-action secondary" onClick={onExitDemo} type="button">Exit Demo</button>
              </>
            ) : (
              <button className="icon-button" type="button" aria-label="Sign Out" onClick={() => void onSignOut().catch((error: unknown) => setDashboardError(error instanceof Error ? error.message : 'Could not sign out.'))}><LogOut size={17} /></button>
            )}
            <button className="icon-button" type="button" aria-label="Trip Members" onClick={() => setActiveTab('people')}>
              <UsersRound size={18} />
            </button>
            <button className="top-avatars" type="button" onClick={() => setActiveTab('people')} aria-label="View Trip Members">
              {members.slice(0, 3).map((member) => <span className={`avatar avatar-small ${member.color}`} key={member.id}>{member.initials}</span>)}
              {members.length > 3 && <span className="avatar-extra">+{members.length - 3}</span>}
            </button>
          </div>
        </header>

        <div className="page-content">
          {demoMode && (
            <>
              <section className="demo-announcement" aria-label="Demonstration mode information">
                <div>
                  <span className="demo-badge">DEMO · SAMPLE DATA</span>
                  <strong>Rajasthan Sample Trip · Day 1-6</strong>
                  <p>Sample profile: {user.email}. Trip edits are disabled; payment controls only simulate actions in this browser.</p>
                </div>
                <button className="primary-button" onClick={onShowDemoSummary} type="button">View Day 6 Summary <ArrowUpRight size={14} /></button>
              </section>
              <section className="demo-guide" aria-label="TripSplit feature guide">
                {([
                  { id: 'expenses', title: 'Expenses', detail: 'Three sample bills; late joiners skip earlier costs.', icon: ReceiptText },
                  { id: 'route', title: 'Route & map', detail: 'Five stops, travel modes, and sample local tips.', icon: Route },
                  { id: 'balances', title: 'Balances', detail: 'See each share and the suggested transfers.', icon: WalletCards },
                  { id: 'people', title: 'People', detail: 'Explore roles and the recorded join dates.', icon: UsersRound },
                ] as const).map(({ id, title, detail, icon: Icon }) => (
                  <button className="demo-guide-item" key={id} onClick={() => setActiveTab(id)} type="button">
                    <Icon size={16} />
                    <span><strong>{title}</strong><small>{detail}</small></span>
                  </button>
                ))}
              </section>
            </>
          )}
          <div className="page-title-row">
            <div>
              <div className="eyebrow"><Compass size={14} /> YOUR ADVENTURE, AT A GLANCE</div>
              <h1>{pageHeading}<span className="title-period">.</span></h1>
              <p className="page-subtitle">A little more exploring, a lot less keeping track.</p>
            </div>
            {!demoMode && workspace.trip.status === 'active' && <button className="primary-button add-expense-top" onClick={openExpenseForm} type="button">
              <Plus size={18} strokeWidth={2.5} /> Add Expense
            </button>}
          </div>

          <section className="trip-hero" aria-label="Trip spending summary">
            <div className="hero-main">
              <div className="hero-label">
                <span className="hero-dot" />
                <span>YOUR BALANCE</span>
                <span className="hero-divider">·</span>
                <span className="hero-trip-name" title={workspace.trip.name}>{workspace.trip.name.toUpperCase()}</span>
              </div>
              <div className={`hero-balance ${currentBalance < 0 ? 'negative' : ''}`}>{signedMoney(currentBalance, currency)}</div>
              <p className="hero-caption">
                {currentBalance > 0
                  ? `Your crew owes you ${formatMoney(currentBalance, currency)} altogether.`
                  : currentBalance < 0
                    ? `You owe ${formatMoney(Math.abs(currentBalance), currency)} to your crew.`
                    : 'You’re all square - nobody left behind.'}
              </p>
              <div className="hero-footer">
                <span><CalendarDays size={15} /> {tripDays(workspace.trip.starts_on, workspace.trip.ends_on)} days</span>
                <span className="hero-footer-divider" />
                <span><UsersRound size={15} /> {members.length} travelers</span>
                <span className="hero-footer-divider" />
                <span><MapPin size={15} /> {stops.length} stops</span>
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="sun-disc" />
              <div className="hero-land hero-land-back" />
              <div className="hero-land hero-land-front" />
              <span className="hero-star star-one">✦</span>
              <span className="hero-star star-two">✦</span>
              <span className="hero-palm">♧</span>
              <div className="hero-art-label"><Sparkles size={13} /> {workspace.trip.name.toUpperCase()}</div>
            </div>
          </section>

          <section className="stats-row" aria-label="Trip totals">
            <article className="stat-card">
              <span className="stat-icon spend-icon"><CreditCard size={17} /></span>
              <div><span className="stat-label">Total Spent</span><strong>{formatMoney(totalSpent, currency)}</strong></div>
              <span className="stat-note">{expenses.length} expenses</span>
            </article>
            <article className="stat-card">
              <span className="stat-icon owed-icon"><ArrowDownLeft size={17} /></span>
              <div><span className="stat-label">You Paid</span><strong>{formatMoney(balances.paid[user.id] ?? 0, currency)}</strong></div>
              <span className="stat-note">so far</span>
            </article>
            <article className="stat-card">
              <span className="stat-icon crew-icon"><UsersRound size={17} /></span>
              <div><span className="stat-label">Your Crew</span><strong>{members.length} people</strong></div>
              <span className="stat-note">all together</span>
            </article>
          </section>

          <div className="content-grid">
            <section className="primary-content">
              <div className="section-heading">
                <div>
                  <h2>{activeTab === 'expenses' ? 'Recent Expenses' : pageHeading}</h2>
                  <p>{activeTab === 'expenses' ? 'Every shared moment, accounted for.' : sectionDescription(activeTab)}</p>
                </div>
              </div>

              {activeTab === 'expenses' && (
                <ExpenseList currency={currency} expenses={expenses} members={members} />
              )}
              {activeTab === 'route' && <RoutePanel
                trip={workspace.trip}
                stops={stops}
                isAdmin={isAdmin && !demoMode && workspace.trip.status === 'active'}
                onAddStop={onAddStop}
                onUpdateTripSettings={onUpdateTripSettings}
                onUpdateTripStop={onUpdateTripStop}
                onDeleteTripStop={onDeleteTripStop}
                onReorderTripStops={onReorderTripStops}
              />}
              {activeTab === 'balances' && (
                <>
                  {workspace.trip.status === 'closed' && <TripSummary
                    balances={balances}
                    currency={currency}
                    expenses={expenses}
                    members={members}
                    startsOn={workspace.trip.starts_on}
                    endsOn={workspace.trip.ends_on}
                    transfers={transfers}
                  />}
                  <BalancePanel
                    balances={balances}
                    transfers={transfers}
                    members={members}
                    payments={activePayments}
                    userId={user.id}
                    currency={currency}
                    onReportPayment={onReportPayment}
                    onRespondToPayment={respondToPayment}
                    onDemoPaymentAction={simulateDemoPayment}
                    onCloseTrip={onCloseTrip}
                    canCloseTrip={isAdmin && workspace.trip.status === 'active' && !demoMode}
                    demoMode={demoMode}
                  />
                </>
              )}
              {activeTab === 'people' && (
                <PeoplePanel
                  members={members}
                  currentUserId={user.id}
                  onLeaveTrip={onLeaveTrip}
                  isAdmin={isAdmin}
                  joinCode={workspace.trip.join_code}
                  requests={workspace.requests}
                  onUpdateUpiId={onUpdateUpiId}
                  onReviewRequest={onReviewRequest}
                  onSetMemberActiveUntil={(memberId, activeUntil) => onSetMemberActiveUntil(memberId, activeUntil)}
                  readOnly={demoMode || workspace.trip.status === 'closed'}
                  tripEndsOn={workspace.trip.ends_on}
                />
              )}
            </section>

            <aside className="right-rail">
              <section className="rail-card">
                <div className="rail-heading">
                  <div><h3>Next Up</h3><span className="rail-overline">ON THE ITINERARY</span></div>
                  <button className="round-arrow" type="button" aria-label="View Route" onClick={() => selectTab('route')}><ArrowUpRight size={16} /></button>
                </div>
                <div className="next-stop">
                  <div className="next-stop-date"><span>{nextStop?.date || 'NEXT'}</span><strong>{nextStop ? '→' : '-'}</strong></div>
                  <div className="next-stop-info"><strong>{nextStop ? `${nextStop.city} awaits` : 'Plan your route'}</strong><span>{nextStop?.detail || 'Add stops to your itinerary'}</span></div>
                  <span className="next-stop-emoji">{nextStop?.icon || '📍'}</span>
                </div>
                <div className="rail-route"><span /><span /><span /></div>
                <div className="rail-route-caption"><span>{stops[0]?.city || workspace.trip.name}</span><span>{stops.at(-1)?.city || 'Add a stop'}</span></div>
              </section>

              <section className="rail-card settle-card">
                <div className="rail-heading">
                  <div><h3>Settle Simply</h3><span className="rail-overline">FEWER TRANSFERS, LESS FUSS</span></div>
                  <span className="settle-icon"><WalletCards size={17} /></span>
                </div>
                {transfers.length === 0 ? (
                  <div className="settled-state"><span><Check size={15} /></span>Everyone’s settled up</div>
                ) : (
                  <div className="settle-preview">
                    {transfers.slice(0, 2).map((transfer) => {
                      const from = members.find((member) => member.id === transfer.from)
                      const to = members.find((member) => member.id === transfer.to)
                      return <div className="transfer-row" key={`${transfer.from}-${transfer.to}`}><span>{from?.name.split(' ')[0]}</span><ArrowUpRight size={13} /><span>{to?.name.split(' ')[0]}</span><strong>{formatMoney(transfer.amountMinor, currency)}</strong></div>
                    })}
                    <button className="text-button rail-link" type="button" onClick={() => selectTab('balances')}>See Full Plan <ArrowUpRight size={14} /></button>
                  </div>
                )}
              </section>

              <section className="tip-card">
                <span className="tip-sparkle"><Sparkles size={17} /></span>
                <p><strong>Shared fairly, automatically.</strong> Expense splits include only members who had joined on that date.</p>
              </section>
            </aside>
          </div>
        </div>
      </main>

      <nav className="mobile-nav" aria-label="Trip sections">
        {navigation.map(({ id, label, icon: Icon }) => (
          <button className={activeTab === id ? 'active' : ''} key={id} onClick={() => selectTab(id)} onFocus={() => { if (id === 'route') prefetchTripMap() }} onPointerEnter={() => { if (id === 'route') prefetchTripMap() }} type="button">
            <Icon size={20} strokeWidth={1.9} /><span>{label}</span>
          </button>
        ))}
      </nav>

      {dashboardError && <div className="toast-error" role="alert">{dashboardError}<button type="button" onClick={() => setDashboardError('')} aria-label="Dismiss error"><X size={15} /></button></div>}

      {isExpenseOpen && (
        <div className="modal-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setExpenseOpen(false)
        }}>
          <section className="expense-modal" role="dialog" aria-modal="true" aria-labelledby="expense-title">
            <div className="modal-header">
              <div><span className="modal-overline">ADD TO THE TRIP</span><h2 id="expense-title">New Expense</h2></div>
              <button className="icon-button close-modal" onClick={() => setExpenseOpen(false)} type="button" aria-label="Close"><X size={19} /></button>
            </div>
            <form onSubmit={addExpense}>
              <label className="field-label" htmlFor="expense-amount">How Much?</label>
              <div className="amount-input-wrap"><span>{currency}</span><input autoFocus id="expense-amount" inputMode="decimal" onChange={(event) => setAmount(event.target.value)} placeholder="0.00" value={amount} /></div>
              <label className="field-label" htmlFor="expense-title-input">What Was It For?</label>
              <input className="text-input" id="expense-title-input" onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Dinner at the Market" value={title} />
              <div className="form-two-col">
                <div><label className="field-label" htmlFor="expense-category">Category</label><select className="text-input" id="expense-category" onChange={(event) => setCategory(event.target.value as Category)} value={category}>{Object.keys(categoryIcon).map((item) => <option key={item} value={item}>{categoryIcon[item as Category]} {item}</option>)}</select></div>
                <div><label className="field-label" htmlFor="expense-date">Date</label><input className="text-input" id="expense-date" max={workspace.trip.ends_on} min={workspace.trip.starts_on} onChange={(event) => {
                  const nextDate = event.target.value
                  setSpentOn(nextDate)
                  const eligible = eligibleIds(memberWindows, nextDate)
                  setSelectedMemberIds(eligible)
                  setExactShares({})
                  if (!eligible.includes(paidBy) && eligible[0]) setPaidBy(eligible[0])
                }} type="date" value={spentOn} /></div>
              </div>
              <label className="field-label" htmlFor="expense-payer">Paid By</label>
              <select className="text-input" id="expense-payer" onChange={(event) => setPaidBy(event.target.value)} value={paidBy}>{members.filter((member) => isAdmin || eligibleMemberIds.has(member.id)).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
              <label className="field-label" htmlFor="expense-split-type">How Should It Be Split?</label>
              <select className="text-input" id="expense-split-type" onChange={(event) => setSplitMode(event.target.value as 'equal' | 'exact')} value={splitMode}>
                <option value="equal">Equal Split</option>
                <option value="exact">Exact Amount per Person</option>
              </select>
              <fieldset className="split-participants">
                <legend>Split among</legend>
                {members.map((member) => {
                  const included = selectedMemberIds.includes(member.id)
                  const eligible = eligibleMemberIds.has(member.id)
                  return (
                    <div className="split-participant-row" key={member.id}>
                      <label>
                        <input
                          checked={included}
                          disabled={!isAdmin && !eligible}
                          onChange={(event) => {
                            setSelectedMemberIds((current) => event.target.checked
                              ? current.includes(member.id) ? current : [...current, member.id]
                              : current.filter((id) => id !== member.id))
                            setExactShares((current) => ({ ...current, [member.id]: '' }))
                          }}
                          type="checkbox"
                        />
                        <span>{member.name}{!eligible ? ' · outside trip dates' : ''}</span>
                      </label>
                      {splitMode === 'exact' && included && (
                        <div className="exact-share-input">
                          <span>{currency}</span>
                          <input
                            aria-label={`Exact share for ${member.name}`}
                            inputMode="decimal"
                            onChange={(event) => setExactShares((current) => ({ ...current, [member.id]: event.target.value }))}
                            placeholder="0.00"
                            value={exactShares[member.id] ?? ''}
                          />
                        </div>
                      )}
                    </div>
                  )
                })}
              </fieldset>
              {isAdmin && <p className="eligibility-note">As the admin, you can explicitly include members who had not joined yet or had already left on this expense date.</p>}
              <label className="fixed-expense-toggle"><input checked={isFixed} onChange={(event) => setIsFixed(event.target.checked)} type="checkbox" /> This Is a Fixed Cost Booked in Advance</label>
              <div className="split-summary">
                <span className="split-summary-icon"><UsersRound size={15} /></span>
                <span>{splitMode === 'equal' ? 'Split equally between ' : 'Exact shares for '}<strong>{selectedMemberIds.length} {selectedMemberIds.length === 1 ? 'person' : 'people'}</strong></span>
              </div>
              {eligibleOnDate.length < members.length && <p className="eligibility-note">Members outside their active dates are excluded unless an admin selects them.</p>}
              {expenseError && <p className="form-error" role="alert">{expenseError}</p>}
              <button className="primary-button submit-expense" type="submit"><Plus size={18} /> Save Expense</button>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

function sectionDescription(tab: Tab) {
  if (tab === 'route') return 'Plan your stops and follow the route together.'
  if (tab === 'balances') return 'A clear picture of who owes what.'
  return 'The people who make the trip.'
}

function ExpenseList({ expenses, members, currency }: { expenses: Expense[]; members: Member[]; currency: string }) {
  const sortedExpenses = useMemo(() => [...expenses].sort((a, b) => b.spentOn.localeCompare(a.spentOn)), [expenses])
  const membersById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members])
  return (
    <div className="expense-list">
      {sortedExpenses.map((expense, index) => {
        const payer = membersById.get(expense.paidBy)
        return (
          <article className="expense-row" key={expense.id}>
            <span className={`expense-category-icon category-${expense.category.toLowerCase()}`}>{categoryIcon[expense.category]}</span>
            <div className="expense-info"><strong>{expense.title}</strong><span>{expense.category} <i /> {shortDate(expense.spentOn)} <i /> Paid by {payer?.name.split(' ')[0]}</span></div>
            <div className="expense-amount"><strong>{formatMoney(expense.amountMinor, currency)}</strong><span>{expense.splits.length} people{expense.isFixed ? ' · fixed' : ''}</span></div>
            {index === 0 && <span className="new-indicator" aria-label="Newest expense" />}
          </article>
        )
      })}
    </div>
  )
}

const travelModeLabels: Record<string, string> = {
  car_cab: 'Car / cab',
  bus: 'Bus',
  train: 'Train',
  flight: 'Flight',
  bike: 'Bike / two-wheeler',
  walking: 'Walking',
  other: 'Other',
}

function dateTimeForInput(value: string | null) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function dateTimeForServer(value: string) {
  return value ? new Date(value).toISOString() : null
}

function TripSettingsForm({
  trip,
  onSave,
}: {
  trip: TripWorkspace['trip']
  onSave: TripDashboardProps['onUpdateTripSettings']
}) {
  const [name, setName] = usePropSyncedState(trip.name)
  const [origin, setOrigin] = usePropSyncedState(trip.origin)
  const [destination, setDestination] = usePropSyncedState(trip.destination)
  const [startsOn, setStartsOn] = usePropSyncedState(trip.starts_on)
  const [endsOn, setEndsOn] = usePropSyncedState(trip.ends_on)
  const [currency, setCurrency] = usePropSyncedState(trip.currency)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onSave({ name, origin, destination, startsOn, endsOn, currency })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save trip settings.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <details className="trip-settings-card">
      <summary>Trip Details and Base Currency</summary>
      <form onSubmit={(event) => void submit(event)}>
        <label className="field-label" htmlFor="trip-setting-name">Trip Name</label>
        <input className="text-input" id="trip-setting-name" maxLength={80} minLength={2} onChange={(event) => setName(event.target.value)} required value={name} />
        <div className="form-two-col">
          <div><label className="field-label" htmlFor="trip-setting-origin">Origin</label><input className="text-input" id="trip-setting-origin" maxLength={100} onChange={(event) => setOrigin(event.target.value)} required value={origin} /></div>
          <div><label className="field-label" htmlFor="trip-setting-destination">Destination</label><input className="text-input" id="trip-setting-destination" maxLength={100} onChange={(event) => setDestination(event.target.value)} required value={destination} /></div>
        </div>
        <div className="form-two-col">
          <div><label className="field-label" htmlFor="trip-setting-start">Starts</label><input className="text-input" id="trip-setting-start" onChange={(event) => setStartsOn(event.target.value)} required type="date" value={startsOn} /></div>
          <div><label className="field-label" htmlFor="trip-setting-end">Ends</label><input className="text-input" id="trip-setting-end" min={startsOn} onChange={(event) => setEndsOn(event.target.value)} required type="date" value={endsOn} /></div>
        </div>
        <label className="field-label" htmlFor="trip-setting-currency">Base Currency</label>
        <select className="text-input" id="trip-setting-currency" onChange={(event) => setCurrency(event.target.value)} value={currency}>
          <option value="INR">INR · Indian Rupee</option>
          <option value="USD">USD · US Dollar</option>
          <option value="EUR">EUR · Euro</option>
          <option value="GBP">GBP · British Pound</option>
          <option value="CAD">CAD · Canadian Dollar</option>
          <option value="AUD">AUD · Australian Dollar</option>
        </select>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="primary-button" disabled={saving} type="submit">{saving ? 'Saving…' : 'Save Trip Details'}</button>
      </form>
    </details>
  )
}

function StopEditor({
  initialStop,
  beforeOptions,
  defaultBeforeStopId,
  positions,
  trip,
  onSave,
  onCancel,
}: {
  initialStop?: RouteStop
  beforeOptions: RouteStop[]
  defaultBeforeStopId: string | null
  positions: [number, number][]
  trip: TripWorkspace['trip']
  onSave: (draft: {
    beforeStopId: string | null
    city: string
    detail: string
    arrivalAt: string | null
    departureAt: string | null
    stayDuration: string
    travelMode: string
    latitude: number | null
    longitude: number | null
  }) => Promise<void>
  onCancel: () => void
}) {
  const [beforeStopId, setBeforeStopId] = usePropSyncedState(defaultBeforeStopId)
  const [city, setCity] = useState(initialStop?.city ?? '')
  const [detail, setDetail] = useState(initialStop?.detail ?? '')
  const [arrivalAt, setArrivalAt] = useState(dateTimeForInput(initialStop?.arrivalAt ?? null))
  const [departureAt, setDepartureAt] = useState(dateTimeForInput(initialStop?.departureAt ?? null))
  const [stayDuration, setStayDuration] = useState(initialStop?.duration ?? '')
  const [travelMode, setTravelMode] = useState(initialStop?.mode || 'car_cab')
  const [latitude, setLatitude] = useState(initialStop?.coordinates ? String(initialStop.coordinates[0]) : '')
  const [longitude, setLongitude] = useState(initialStop?.coordinates ? String(initialStop.coordinates[1]) : '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const selectedPosition = validCoordinatePair(latitude, longitude)
  const isOrigin = initialStop?.kind === 'origin'
  const prefix = initialStop ? `stop-${initialStop.id}` : 'new-stop'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (arrivalAt && departureAt && departureAt < arrivalAt) {
      setError('Departure must be at or after arrival.')
      return
    }
    const hasCoordinates = Boolean(latitude.trim() || longitude.trim())
    const coordinates = validCoordinatePair(latitude, longitude)
    if (hasCoordinates && !coordinates) {
      setError('Enter both valid coordinates or leave both blank.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave({
        beforeStopId: initialStop ? null : beforeStopId,
        city,
        detail,
        arrivalAt: dateTimeForServer(arrivalAt),
        departureAt: dateTimeForServer(departureAt),
        stayDuration,
        travelMode: isOrigin ? '' : travelMode,
        latitude: coordinates?.[0] ?? null,
        longitude: coordinates?.[1] ?? null,
      })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save this stop.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="add-stop-form" onSubmit={(event) => void submit(event)}>
      <h3>{initialStop ? `Edit ${initialStop.city}` : 'Add a Route Stop'}</h3>
      {!initialStop && (
        <div>
          <label className="field-label" htmlFor={`${prefix}-before`}>Insert Before</label>
          <select className="text-input" id={`${prefix}-before`} onChange={(event) => setBeforeStopId(event.target.value || null)} value={beforeStopId ?? ''}>
            <option value="">At the End of the Route</option>
            {beforeOptions.map((stop) => <option key={stop.id} value={stop.id}>{stop.kind === 'destination' ? 'Destination' : stop.city}</option>)}
          </select>
        </div>
      )}
      <div className="form-two-col">
        <div><label className="field-label" htmlFor={`${prefix}-city`}>City or Place</label><input className="text-input" id={`${prefix}-city`} maxLength={100} onChange={(event) => setCity(event.target.value)} required value={city} /></div>
        {!isOrigin && <div><label className="field-label" htmlFor={`${prefix}-mode`}>Travel Mode from Previous Stop</label><select className="text-input" id={`${prefix}-mode`} onChange={(event) => setTravelMode(event.target.value)} value={travelMode}>{Object.entries(travelModeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>}
      </div>
      <div className="form-two-col">
        <div><label className="field-label" htmlFor={`${prefix}-arrival`}>Planned Arrival</label><input className="text-input" id={`${prefix}-arrival`} max={`${trip.ends_on}T23:59`} min={`${trip.starts_on}T00:00`} onChange={(event) => setArrivalAt(event.target.value)} type="datetime-local" value={arrivalAt} /></div>
        <div><label className="field-label" htmlFor={`${prefix}-departure`}>Planned Departure</label><input className="text-input" id={`${prefix}-departure`} max={`${trip.ends_on}T23:59`} min={`${trip.starts_on}T00:00`} onChange={(event) => setDepartureAt(event.target.value)} type="datetime-local" value={departureAt} /></div>
      </div>
      <label className="field-label" htmlFor={`${prefix}-duration`}>Duration of Stay</label>
      <input className="text-input" id={`${prefix}-duration`} maxLength={80} onChange={(event) => setStayDuration(event.target.value)} placeholder="e.g. 2 Nights" value={stayDuration} />
      <label className="field-label" htmlFor={`${prefix}-notes`}>Notes</label>
      <textarea className="text-input" id={`${prefix}-notes`} maxLength={1000} onChange={(event) => setDetail(event.target.value)} placeholder="Add Useful Details About This Stop" rows={3} value={detail} />
      <div className="stop-location-picker">
        <div className="stop-location-heading"><span>Select a Location <small>(Optional)</small></span><p>Click or tap the map to set coordinates.</p></div>
        <Suspense fallback={<div className="stop-location-map-loading" role="status">Loading location map…</div>}>
          <StopLocationMap
            center={selectedPosition ?? positions[0] ?? defaultMapCenter}
            onSelect={(position) => {
              setLatitude(String(Number(position[0].toFixed(6))))
              setLongitude(String(Number(position[1].toFixed(6))))
            }}
            position={selectedPosition}
            zoom={selectedPosition || positions.length > 0 ? 7 : 5}
          />
        </Suspense>
      </div>
      <div className="form-two-col">
        <div><label className="field-label" htmlFor={`${prefix}-latitude`}>Latitude (Optional)</label><input className="text-input" id={`${prefix}-latitude`} inputMode="decimal" onChange={(event) => setLatitude(event.target.value)} placeholder="e.g. 26.9124" value={latitude} /></div>
        <div><label className="field-label" htmlFor={`${prefix}-longitude`}>Longitude (Optional)</label><input className="text-input" id={`${prefix}-longitude`} inputMode="decimal" onChange={(event) => setLongitude(event.target.value)} placeholder="e.g. 75.7873" value={longitude} /></div>
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      <div className="stop-form-actions">
        <button className="primary-button" disabled={saving} type="submit">{saving ? 'Saving…' : initialStop ? 'Save Stop' : 'Add Stop'}</button>
        <button className="secondary-button" onClick={onCancel} type="button">Cancel</button>
      </div>
    </form>
  )
}

function RoutePanel({
  trip,
  stops,
  isAdmin,
  onAddStop,
  onUpdateTripSettings,
  onUpdateTripStop,
  onDeleteTripStop,
  onReorderTripStops,
}: {
  trip: TripWorkspace['trip']
  stops: RouteStop[]
  isAdmin: boolean
  onAddStop: TripDashboardProps['onAddStop']
  onUpdateTripSettings: TripDashboardProps['onUpdateTripSettings']
  onUpdateTripStop: TripDashboardProps['onUpdateTripStop']
  onDeleteTripStop: TripDashboardProps['onDeleteTripStop']
  onReorderTripStops: TripDashboardProps['onReorderTripStops']
}) {
  const [adding, setAdding] = useState(false)
  const [editingStopId, setEditingStopId] = useState('')
  const [error, setError] = useState('')
  const positions = useMemo(() => stops.flatMap((stop) => stop.coordinates ? [stop.coordinates] : []), [stops])
  const beforeOptions = useMemo(() => stops.filter((stop) => stop.kind !== 'origin'), [stops])
  const defaultBeforeStopId = stops.find((stop) => stop.kind === 'destination')?.id ?? null

  async function moveStop(stopId: string, direction: -1 | 1) {
    const index = stops.findIndex((stop) => stop.id === stopId)
    const targetIndex = index + direction
    if (index < 0 || !stops[targetIndex] || stops[index].kind !== 'intermediate' || stops[targetIndex].kind !== 'intermediate') return
    const reordered = [...stops]
    ;[reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]]
    try {
      await onReorderTripStops(reordered.map((stop) => stop.id))
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reorder the route.')
    }
  }

  async function saveStop(stopId: string | null, draft: Parameters<TripDashboardProps['onAddStop']>[0]) {
    if (stopId) {
      await onUpdateTripStop(stopId, {
        city: draft.city,
        detail: draft.detail,
        arrivalAt: draft.arrivalAt,
        departureAt: draft.departureAt,
        stayDuration: draft.stayDuration,
        travelMode: draft.travelMode,
        latitude: draft.latitude,
        longitude: draft.longitude,
      })
      setEditingStopId('')
    } else {
      await onAddStop(draft)
      setAdding(false)
    }
    setError('')
  }

  return (
    <div className="route-panel">
      {isAdmin && <TripSettingsForm trip={trip} onSave={onUpdateTripSettings} />}
      {positions.length > 0 && (
        <section className="route-map-card" aria-label="Trip route map">
          <div className="route-map-heading">
            <div><h3>Follow the Route</h3><p>{trip.origin || stops[0]?.city} to {trip.destination || stops.at(-1)?.city} · Road legs follow mapped roads</p></div>
            <span><MapPin size={14} /> Trip Map</span>
          </div>
          <Suspense fallback={<div className="route-map-loading" role="status">Loading route map…</div>}>
            <RouteMap defaultCenter={defaultMapCenter} positions={positions} stops={stops} />
          </Suspense>
          <div className="route-map-legend" aria-label="Map route legend">
            <span><i className="route-legend-line road" /> Road route</span>
            <span><i className="route-legend-line direct" /> Transit or unavailable route</span>
          </div>
        </section>
      )}
      {stops.length === 0 && <div className="route-empty">Your trip has no route points yet. {isAdmin ? 'Add the first stop below.' : 'Ask a trip admin to plan the route.'}</div>}
      <div className="route-list">
        {stops.map((stop, index) => (
          <article className="route-stop" key={stop.id}>
            <div className={`route-marker ${stop.kind !== 'intermediate' ? 'endpoint' : ''}`}><span>{stop.icon}</span></div>
            {index < stops.length - 1 && <div className="route-connector" />}
            <div className="route-stop-copy">
              <div><strong>{stop.city}</strong><span className="route-date">{stop.kind === 'origin' ? 'Origin' : stop.kind === 'destination' ? 'Destination' : `Stop ${index}`}</span></div>
              {(stop.arrivalAt || stop.departureAt) && <p className="route-time-note">{stop.arrivalAt ? `Arrive ${routeDateTimeFormatter.format(new Date(stop.arrivalAt))}` : ''}{stop.arrivalAt && stop.departureAt ? ' · ' : ''}{stop.departureAt ? `Depart ${routeDateTimeFormatter.format(new Date(stop.departureAt))}` : ''}</p>}
              {stop.detail && <p>{stop.detail}</p>}
              {stop.kind !== 'origin' && <span className="route-mode">Travel to this stop · {travelModeLabels[stop.mode] ?? stop.mode}</span>}
              {stop.duration && <span className="route-mode">Stay · {stop.duration}</span>}
              {isAdmin && editingStopId === stop.id ? (
                <StopEditor
                  key={stop.id}
                  defaultBeforeStopId={defaultBeforeStopId}
                  initialStop={stop}
                  beforeOptions={beforeOptions}
                  positions={positions}
                  trip={trip}
                  onCancel={() => setEditingStopId('')}
                  onSave={(draft) => saveStop(stop.id, draft)}
                />
              ) : isAdmin && (
                <div className="route-stop-actions">
                  <button className="text-button" onClick={() => setEditingStopId(stop.id)} type="button">Edit</button>
                  {stop.kind === 'intermediate' && index > 0 && stops[index - 1].kind === 'intermediate' && <button className="text-button" onClick={() => void moveStop(stop.id, -1)} type="button">Move Up</button>}
                  {stop.kind === 'intermediate' && stops[index + 1]?.kind === 'intermediate' && <button className="text-button" onClick={() => void moveStop(stop.id, 1)} type="button">Move Down</button>}
                  {stop.kind === 'intermediate' && <button className="text-button danger-link" onClick={() => {
                    if (window.confirm(`Remove ${stop.city} from the route?`)) {
                      void onDeleteTripStop(stop.id).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not remove this stop.'))
                    }
                  }} type="button">Remove</button>}
                </div>
              )}
            </div>
          </article>
        ))}
      </div>
      {error && <p className="form-error" role="alert">{error}</p>}
      {isAdmin && !adding && <button className="primary-button route-add-button" onClick={() => setAdding(true)} type="button"><Plus size={17} /> Add a Route Stop</button>}
      {isAdmin && adding && <StopEditor
        defaultBeforeStopId={defaultBeforeStopId}
        beforeOptions={beforeOptions}
        positions={positions}
        trip={trip}
        onCancel={() => setAdding(false)}
        onSave={(draft) => saveStop(null, draft)}
      />}
    </div>
  )
}

function TripSummary({
  expenses,
  members,
  balances,
  transfers,
  currency,
  startsOn,
  endsOn,
}: {
  expenses: Expense[]
  members: Member[]
  balances: ReturnType<typeof computeBalances>
  transfers: Transfer[]
  currency: string
  startsOn: string
  endsOn: string
}) {
  const summary = useMemo(() => {
    const byCategory = new Map<string, number>()
    const byDate = new Map<string, number>()
    let totalSpent = 0
    for (const expense of expenses) {
      totalSpent += expense.amountMinor
      byCategory.set(expense.category, (byCategory.get(expense.category) ?? 0) + expense.amountMinor)
      byDate.set(expense.spentOn, (byDate.get(expense.spentOn) ?? 0) + expense.amountMinor)
    }
    const startTime = new Date(`${startsOn}T00:00:00Z`).getTime()
    const endTime = new Date(`${endsOn}T00:00:00Z`).getTime()
    const dayCount = Math.max(1, Math.floor((endTime - startTime) / 86_400_000) + 1)
    const dayTotals = dayCount <= 60
      ? Array.from({ length: dayCount }, (_, index) => {
        const date = new Date(startTime + index * 86_400_000).toISOString().slice(0, 10)
        return { label: `Day ${index + 1}`, totalMinor: byDate.get(date) ?? 0 }
      })
      : [...byDate].sort(([left], [right]) => left.localeCompare(right)).map(([date, totalMinor]) => ({
        label: shortDateFormatter.format(new Date(`${date}T12:00:00`)),
        totalMinor,
      }))
    return {
      totalSpent,
      categories: [...byCategory].map(([category, totalMinor]) => ({ category, totalMinor }))
        .sort((left, right) => right.totalMinor - left.totalMinor),
      dayTotals,
    }
  }, [endsOn, expenses, startsOn])
  const maxCategory = Math.max(...summary.categories.map(({ totalMinor }) => totalMinor), 1)
  const maxDay = Math.max(...summary.dayTotals.map(({ totalMinor }) => totalMinor), 1)
  const membersById = new Map(members.map((member) => [member.id, member]))

  return (
    <section className="trip-summary" aria-labelledby="trip-summary-title">
      <header className="trip-summary-heading">
        <div><span className="eyebrow">TRIP CLOSED · FINAL REPORT</span><h2 id="trip-summary-title">Trip Spending Analysis</h2><p>Paid amounts, actual shares, and a minimized settlement plan.</p></div>
        <div className="trip-summary-total"><span>Total trip cost</span><strong>{formatMoney(summary.totalSpent, currency)}</strong></div>
      </header>
      <section className="summary-person-table" aria-label="Per-person trip costs">
        <div className="summary-table-heading"><strong>Per-Person Spend</strong><span>Paid vs. Consumed</span></div>
        {members.map((member) => (
          <div className="summary-person-row" key={member.id}>
            <span className={`avatar ${member.color}`}>{member.initials}</span>
            <strong>{member.name}</strong>
            <span>Paid {formatMoney(balances.paid[member.id] ?? 0, currency)}</span>
            <span>Share {formatMoney(balances.consumed[member.id] ?? 0, currency)}</span>
            <b>{signedMoney(balances.net[member.id] ?? 0, currency)}</b>
          </div>
        ))}
      </section>
      <div className="trip-summary-charts">
        <section className="summary-chart-card">
          <h3>Spend by Category</h3>
          <div className="summary-category-list" role="img" aria-label="Category spending breakdown">
            {summary.categories.map(({ category, totalMinor }) => (
              <div className="summary-category-row" key={category}>
                <div><span>{categoryIcon[category as Category]} {category}</span><strong>{formatMoney(totalMinor, currency)}</strong></div>
                <span className="summary-bar-track"><span style={{ width: `${totalMinor / maxCategory * 100}%` }} /></span>
              </div>
            ))}
            {summary.categories.length === 0 && <p className="route-empty">No expenses were recorded.</p>}
          </div>
        </section>
        <section className="summary-chart-card">
          <h3>Spend by Day</h3>
          <div className="summary-day-chart" role="img" aria-label="Day-wise spending trend">
            {summary.dayTotals.map(({ label, totalMinor }) => (
              <div className="summary-day-column" key={label}>
                <strong>{totalMinor > 0 ? formatMoney(totalMinor, currency) : '-'}</strong>
                <span className="summary-day-track"><span style={{ height: `${totalMinor / maxDay * 100}%` }} /></span>
                <small>{label}</small>
              </div>
            ))}
            {summary.dayTotals.length === 0 && <p className="route-empty">No daily spending data.</p>}
          </div>
        </section>
      </div>
      <section className="summary-settlement">
        <div><h3>Minimized Settlement</h3><p>{transfers.length} {transfers.length === 1 ? 'transfer' : 'transfers'} settle the outstanding balances.</p></div>
        {transfers.length === 0
          ? <p className="empty-settlement">Everyone is settled up.</p>
          : transfers.map((transfer) => (
            <div className="summary-transfer-row" key={`${transfer.from}-${transfer.to}`}>
              <span>{membersById.get(transfer.from)?.name ?? 'Former member'} pays {membersById.get(transfer.to)?.name ?? 'Former member'}</span>
              <strong>{formatMoney(transfer.amountMinor, currency)}</strong>
            </div>
          ))}
      </section>
    </section>
  )
}

function BalancePanel({
  balances,
  transfers,
  members,
  payments,
  userId,
  onReportPayment,
  onRespondToPayment,
  onDemoPaymentAction,
  currency,
  onCloseTrip,
  canCloseTrip,
  demoMode,
}: {
  balances: ReturnType<typeof computeBalances>
  transfers: ReturnType<typeof simplifyDebts>
  members: Member[]
  payments: TripPayment[]
  userId: string
  onReportPayment: (payeeUserId: string, amountMinor: number) => Promise<void>
  onRespondToPayment: (paymentId: string, confirm: boolean) => Promise<void>
  onDemoPaymentAction: (transfer: Transfer) => void
  currency: string
  onCloseTrip: () => Promise<void>
  canCloseTrip: boolean
  demoMode: boolean
}) {
  const [paymentError, setPaymentError] = useState('')
  const [busyPaymentId, setBusyPaymentId] = useState('')
  const [copiedUpiId, setCopiedUpiId] = useState('')

  async function copyUpiId(memberId: string, upiId: string) {
    try {
      await navigator.clipboard.writeText(upiId)
      setCopiedUpiId(memberId)
      setPaymentError('')
      window.setTimeout(() => {
        setCopiedUpiId((current) => current === memberId ? '' : current)
      }, 2000)
    } catch {
      setPaymentError('Could not copy the UPI ID. You can find it in People and copy it manually.')
    }
  }

  async function runPaymentAction(id: string, action: () => Promise<void>) {
    setPaymentError('')
    setBusyPaymentId(id)
    try {
      await action()
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'Could not update this payment.')
    } finally {
      setBusyPaymentId('')
    }
  }

  async function closeTrip() {
    if (!window.confirm('Close this trip and create its final cost report? You will no longer be able to edit the trip or add expenses.')) return
    await runPaymentAction('close-trip', onCloseTrip)
  }

  return (
    <div className="balance-list">
      {members.map((member) => {
        const net = balances.net[member.id] ?? 0
        return (
          <article className="balance-row" key={member.id}>
            <span className={`avatar ${member.color}`}>{member.initials}</span>
            <div className="balance-person"><strong>{member.name}{member.id === userId && <span className="you-badge">YOU</span>}</strong><span>Paid {formatMoney(balances.paid[member.id] ?? 0, currency)} · Share {formatMoney(balances.consumed[member.id] ?? 0, currency)}</span></div>
            <strong className={`balance-net ${net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>{signedMoney(net, currency)}</strong>
          </article>
        )
      })}
      <div className="settlement-plan">
        <div className="plan-title"><span><Check size={15} /></span><strong>Suggested Settlement</strong><small>{transfers.length} {transfers.length === 1 ? 'transfer' : 'transfers'}</small></div>
        {transfers.length === 0 ? <p className="empty-settlement">Everyone is square. Nice work, crew.</p> : transfers.map((transfer) => {
          const from = members.find((member) => member.id === transfer.from)
          const to = members.find((member) => member.id === transfer.to)
          const canPay = transfer.from === userId
          const canReceive = transfer.to === userId
          const pendingPayment = findPendingTripPayment(payments, transfer.from, transfer.to)
          const receiveActionId = `receive-${transfer.from}-${transfer.to}`
          const payeeUpiId = to?.upiId
          return (
            <div className="plan-transfer" key={`${transfer.from}-${transfer.to}`}>
              <span>{from?.name.split(' ')[0]} pays {to?.name.split(' ')[0]}</span>
              <strong>{formatMoney(transfer.amountMinor, currency)}</strong>
              {demoMode ? (
                <div className="demo-payment-controls">
                  {pendingPayment ? (
                    <>
                      <button
                        className="payment-action-button"
                        disabled={busyPaymentId === pendingPayment.id}
                        onClick={() => void runPaymentAction(
                          pendingPayment.id,
                          () => onRespondToPayment(pendingPayment.id, true),
                        )}
                        type="button"
                      >
                        {busyPaymentId === pendingPayment.id ? 'Saving…' : 'Confirm Received (Demo)'}
                      </button>
                      <button
                        className="payment-action-button secondary"
                        disabled={busyPaymentId === pendingPayment.id}
                        onClick={() => void runPaymentAction(
                          pendingPayment.id,
                          () => onRespondToPayment(pendingPayment.id, false),
                        )}
                        type="button"
                      >
                        Not Received (Demo)
                      </button>
                    </>
                  ) : (
                    <button
                      className="payment-action-button"
                      disabled={busyPaymentId === `demo-receive-${transfer.from}-${transfer.to}`}
                      onClick={() => void runPaymentAction(
                        `demo-receive-${transfer.from}-${transfer.to}`,
                        async () => { onDemoPaymentAction(transfer) },
                      )}
                      type="button"
                    >
                      Mark Received (Demo)
                    </button>
                  )}
                  <small>As the recipient, Aman can mark this transfer received in the demo. No payment is made.</small>
                </div>
              ) : pendingPayment ? (
                canReceive ? (
                  <button
                    className="payment-action-button"
                    disabled={busyPaymentId === receiveActionId}
                    onClick={() => void runPaymentAction(
                      receiveActionId,
                      () => onRespondToPayment(pendingPayment.id, true),
                    )}
                    type="button"
                  >
                    {busyPaymentId === receiveActionId ? 'Saving…' : 'Mark Received'}
                  </button>
                ) : (
                  <span className="payment-pending">Waiting for {to?.name.split(' ')[0] ?? 'recipient'} to confirm</span>
                )
              ) : canReceive ? (
                <span className="payment-pending">
                  Waiting for {from?.name.split(' ')[0] ?? 'payer'} to report payment
                </span>
              ) : canPay ? (
                  <>
                    {payeeUpiId
                      ? (
                        <button
                          className="copy-upi-button"
                          onClick={() => void copyUpiId(transfer.to, payeeUpiId)}
                          type="button"
                        >
                          {copiedUpiId === to.id ? <CopyCheck size={14} /> : <Copy size={14} />}
                          {copiedUpiId === to.id ? 'Copied' : 'Copy UPI ID'}
                        </button>
                      )
                      : <span className="payment-unavailable">UPI ID not added</span>}
                    <button
                      className="payment-action-button"
                      disabled={busyPaymentId === `report-${transfer.from}-${transfer.to}`}
                      onClick={() => void runPaymentAction(
                        `report-${transfer.from}-${transfer.to}`,
                        () => onReportPayment(transfer.to, transfer.amountMinor),
                      )}
                      type="button"
                    >
                      {busyPaymentId === `report-${transfer.from}-${transfer.to}` ? 'Saving…' : 'I’ve Paid'}
                    </button>
                  </>
              ) : null}
            </div>
          )
        })}
        {!demoMode && transfers.some((transfer) => transfer.from === userId) && (
          <p className="payment-disclaimer">Copy the recipient’s UPI ID and enter it in your UPI app to pay. Verify the recipient and amount before sending. After you send it, select “I’ve paid”; the recipient must confirm it before balances update. TripSplit does not verify bank transactions.</p>
        )}
        {!demoMode && transfers.some((transfer) => transfer.to === userId) && (
          <p className="payment-disclaimer">Mark a transfer received only after checking your UPI app or bank. This manual confirmation updates the group balance; TripSplit cannot verify the transaction.</p>
        )}
      </div>
      {paymentError && <p className="form-error payment-error" role="alert">{paymentError}</p>}
      {payments.length > 0 && (
        <section className="payment-history" aria-label="Payment activity">
          <h3>Payment Activity</h3>
          {payments.map((payment) => {
            const payer = members.find((member) => member.id === payment.payer_user_id)
            const payee = members.find((member) => member.id === payment.payee_user_id)
            const isPayee = payment.payee_user_id === userId
            const actionId = `review-${payment.id}`
            return (
              <article className="payment-history-row" key={payment.id}>
                <div className="payment-history-summary">
                  <strong>{payer?.name ?? 'Former member'} → {payee?.name ?? 'Former member'}</strong>
                  <span>{formatMoney(payment.amount_minor, currency)}</span>
                </div>
                {payment.status === 'pending' ? (
                  <div className="payment-history-status">
                    <span>{isPayee ? 'Payer reported this as paid.' : 'Awaiting recipient confirmation.'}</span>
                    {isPayee && (
                      <div className="payment-history-actions">
                        <button
                          className="payment-action-button"
                          disabled={busyPaymentId === actionId}
                          onClick={() => void runPaymentAction(actionId, () => onRespondToPayment(payment.id, true))}
                          type="button"
                        >
                          {busyPaymentId === actionId ? 'Saving…' : 'Mark Received'}
                        </button>
                        <button
                          className="payment-action-button secondary"
                          disabled={busyPaymentId === actionId}
                          onClick={() => void runPaymentAction(actionId, () => onRespondToPayment(payment.id, false))}
                          type="button"
                        >
                          Not Received
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <span className={`payment-status ${payment.status}`}>
                    {payment.status === 'confirmed' ? 'Recipient confirmed' : 'Recipient did not confirm'}
                  </span>
                )}
              </article>
            )
          })}
        </section>
      )}
      {canCloseTrip && <section className="trip-close-card"><div><strong>Ready to Wrap Up?</strong><p>Close the trip to generate the final per-person report and spending charts.</p></div><button className="primary-button" disabled={busyPaymentId === 'close-trip'} onClick={() => void closeTrip()} type="button">{busyPaymentId === 'close-trip' ? 'Closing…' : 'Close Trip and View Report'}</button></section>}
    </div>
  )
}

function MemberActivityEditor({
  member,
  tripEndsOn,
  onSave,
}: {
  member: Member
  tripEndsOn: string
  onSave: (activeUntil: string | null) => Promise<void>
}) {
  const [activeUntil, setActiveUntil] = usePropSyncedState(member.activeUntil ?? '')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError('')
    try {
      await onSave(activeUntil || null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not update this member.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="member-activity-form" onSubmit={(event) => void submit(event)}>
      <label htmlFor={`member-active-until-${member.id}`}>Last Active Day</label>
      <input
        id={`member-active-until-${member.id}`}
        max={tripEndsOn}
        min={member.activeFrom}
        onChange={(event) => setActiveUntil(event.target.value)}
        type="date"
        value={activeUntil}
      />
      <button className="text-button" disabled={saving} type="submit">{saving ? 'Saving…' : activeUntil ? 'Save Date' : 'Set Active Again'}</button>
      {error && <span className="form-error" role="alert">{error}</span>}
    </form>
  )
}

function PeoplePanel({
  members,
  currentUserId,
  isAdmin,
  joinCode,
  requests,
  onUpdateUpiId,
  onReviewRequest,
  onSetMemberActiveUntil,
  onLeaveTrip,
  tripEndsOn,
  readOnly,
}: {
  members: Member[]
  currentUserId: string
  isAdmin: boolean
  joinCode: string
  requests: TripWorkspace['requests']
  onUpdateUpiId: TripDashboardProps['onUpdateUpiId']
  onReviewRequest: TripDashboardProps['onReviewRequest']
  onSetMemberActiveUntil: TripDashboardProps['onSetMemberActiveUntil']
  onLeaveTrip: TripDashboardProps['onLeaveTrip']
  tripEndsOn: string
  readOnly: boolean
}) {
  const [copied, setCopied] = useState<'code' | 'link' | ''>('')
  const [error, setError] = useState('')
  const today = localDateString()
  const [upiId, setUpiId] = useState(() => members.find((member) => member.id === currentUserId)?.upiId ?? '')
  const [upiSaved, setUpiSaved] = useState(false)
  const [savingUpiId, setSavingUpiId] = useState(false)
  const [confirmLeave, setConfirmLeave] = useState(false)
  const [leaving, setLeaving] = useState(false)

  async function confirmLeaveTrip() {
    setLeaving(true)
    setError('')
    try {
      await onLeaveTrip()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not leave this trip.')
    } finally {
      setLeaving(false)
    }
  }

  async function copyInvite(value: 'code' | 'link') {
    try {
      if (value === 'code') {
        await navigator.clipboard.writeText(joinCode)
      } else {
        const inviteUrl = new URL('/', window.location.origin)
        inviteUrl.searchParams.set('join', joinCode)
        await navigator.clipboard.writeText(inviteUrl.toString())
      }
      setCopied(value)
      setError('')
      window.setTimeout(() => setCopied(''), 2000)
    } catch {
      setError(`Could not copy the ${value === 'link' ? 'invite link' : 'code'}. Select and copy it manually.`)
    }
  }

  async function saveUpiId(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSavingUpiId(true)
    setError('')
    setUpiSaved(false)
    try {
      const normalizedUpiId = normalizeUpiId(upiId)
      await onUpdateUpiId(normalizedUpiId)
      setUpiId(normalizedUpiId ?? '')
      setUpiSaved(true)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save your UPI ID.')
    } finally {
      setSavingUpiId(false)
    }
  }

  return (
    <div className="people-list">
      {readOnly ? (
        <section className="demo-readonly-info">
          <strong>Sample Members and Join Dates</strong>
          <p>This demonstration profile has no active invite code or payment account.</p>
        </section>
      ) : (
        <>
          <section className="upi-settings-card">
            <div>
              <strong>Your UPI ID <small>(Optional)</small></strong>
              <p>Trip members can see it to pay you. Never enter your UPI PIN here.</p>
            </div>
            <form onSubmit={(event) => void saveUpiId(event)}>
              <input
                autoCapitalize="none"
                autoComplete="off"
                className="text-input"
                maxLength={255}
                onChange={(event) => {
                  setUpiId(event.target.value)
                  setUpiSaved(false)
                }}
                placeholder="name@bank"
                spellCheck={false}
                value={upiId}
              />
              <button className="primary-button" disabled={savingUpiId} type="submit">
                {savingUpiId ? 'Saving…' : upiId.trim() ? 'Save UPI ID' : 'Remove UPI ID'}
              </button>
            </form>
            {upiSaved && <p className="upi-save-status" role="status">UPI ID saved.</p>}
          </section>
          <section className="group-code-card">
            <div><span className="rail-overline">INVITE PEOPLE TO THIS TRIP</span><strong>{joinCode}</strong><p>Share the invite link or code. New people must be approved by a trip admin.</p></div>
            <div className="invite-actions">
              <button className="primary-button" onClick={() => void copyInvite('link')} type="button">{copied === 'link' ? <CopyCheck size={16} /> : <Copy size={16} />}{copied === 'link' ? 'Link Copied' : 'Copy Invite Link'}</button>
              <button className="secondary-button" onClick={() => void copyInvite('code')} type="button">{copied === 'code' ? 'Code Copied' : 'Copy Code'}</button>
            </div>
          </section>
        </>
      )}
      {members.map((member) => (
        <article className="person-row" key={member.id}>
          <span className={`avatar ${member.color}`}>{member.initials}</span>
          <div className="person-info">
            <strong>{member.name}{member.id === currentUserId && <span className="you-badge">YOU</span>}</strong>
            <span>{member.role} · Joined {routeDateTimeFormatter.format(new Date(member.joinedAt))}</span>
            {member.upiId && <small className="person-upi-id">{member.upiId}</small>}
          </div>
          <span className={`member-status ${member.leftAt || (member.activeUntil && member.activeUntil < today) ? 'inactive' : ''}`}>
            <span />
            {member.leftAt
              ? `Left on ${dateFromTimestamp(member.leftAt)}`
              : member.activeUntil && member.activeUntil < today
                ? `Left after ${shortDate(member.activeUntil)}`
                : 'Active'}
          </span>
          {!member.leftAt && member.lastLeftAt && <span className="member-history-note">Rejoined · Last left {dateFromTimestamp(member.lastLeftAt)}</span>}
          {!readOnly && (isAdmin || member.id === currentUserId) && <MemberActivityEditor
            member={member}
            tripEndsOn={tripEndsOn}
            onSave={(activeUntil) => onSetMemberActiveUntil(member.id, activeUntil)}
          />}
          {!readOnly && member.id === currentUserId && member.role === 'Member' && (
            <div className="leave-trip-control">
              {confirmLeave ? (
                <>
                  <p>You will lose access immediately. Your expenses and payments stay saved, and you can request to rejoin with the group code.</p>
                  <button className="text-button" disabled={leaving} onClick={() => setConfirmLeave(false)} type="button">Cancel</button>
                  <button
                    className="member-leave-button confirm"
                    disabled={leaving}
                    onClick={() => void confirmLeaveTrip()}
                    type="button"
                  >{leaving ? 'Leaving…' : 'Confirm Leave'}</button>
                </>
              ) : (
                <button className="member-leave-button" onClick={() => setConfirmLeave(true)} type="button"><LogOut size={14} /> Leave Trip</button>
              )}
            </div>
          )}
        </article>
      ))}
      {isAdmin && requests.length > 0 && (
        <section className="join-requests">
          <div className="join-requests-heading"><strong>Join Requests</strong><span>{requests.length} pending</span></div>
          {requests.map((request) => (
            <article className="join-request-row" key={request.id}>
              <div><strong>{request.name}</strong><span>Requested {shortDate(request.requested_at.slice(0, 10))}</span></div>
              <div className="join-request-actions">
                <button className="approve-button" onClick={() => void onReviewRequest(request.id, true).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not approve request.'))} type="button"><Check size={15} /> Approve</button>
                <button className="reject-button" onClick={() => void onReviewRequest(request.id, false).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : 'Could not reject request.'))} type="button">Decline</button>
              </div>
            </article>
          ))}
        </section>
      )}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>
  )
}

export default App
