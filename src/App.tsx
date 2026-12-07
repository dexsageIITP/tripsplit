import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { divIcon } from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap, useMapEvents } from 'react-leaflet'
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
  UserRound,
  UsersRound,
  WalletCards,
  X,
} from 'lucide-react'
import 'leaflet/dist/leaflet.css'
import {
  applyConfirmedPayments,
  computeBalances,
  eligibleIds,
  formatMoney,
  parseMoney,
  simplifyDebts,
  splitEqual,
  type ExpenseLite,
  type Transfer,
} from './lib/money'
import { buildUpiPaymentUrl, normalizeUpiId } from './lib/upi'
import type { TripPayment, TripWorkspace } from './lib/trips'
import './App.css'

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
  activeFrom: string
  activeUntil: string | null
  color: string
  upiId: string | null
}

type Expense = Omit<ExpenseLite, 'category'> & {
  title: string
  category: Category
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

function shortDate(date: string) {
  const [, month, day] = date.split('-')
  return new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' }).format(
    new Date(Number(date.slice(0, 4)), Number(month) - 1, Number(day), 12),
  )
}

function signedMoney(value: number) {
  if (value === 0) return formatMoney(0)
  return `${value > 0 ? '+' : '−'}${formatMoney(Math.abs(value))}`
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
  onSignOut: () => Promise<void>
  onRefresh: () => Promise<void>
  onAddExpense: (expense: Omit<Expense, 'id'>) => Promise<void>
  onAddStop: (stop: {
    city: string
    detail: string
    visitDate: string
    transport: string
    duration: string
    latitude: number | null
    longitude: number | null
  }) => Promise<void>
  onUpdateUpiId: (upiId: string | null) => Promise<void>
  onReportPayment: (payeeUserId: string, amountMinor: number) => Promise<void>
  onMarkPaymentReceived: (payerUserId: string, amountMinor: number) => Promise<void>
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
  onSignOut,
  onRefresh,
  onAddExpense,
  onAddStop,
  onUpdateUpiId,
  onReportPayment,
  onMarkPaymentReceived,
  onRespondToPayment,
  onReviewRequest,
  refreshing,
  demoMode = false,
  onExitDemo,
  onShowDemoSummary,
}: TripDashboardProps) {
  const [activeTab, setActiveTab] = useState<Tab>('expenses')
  const [isExpenseOpen, setExpenseOpen] = useState(false)
  const [expenseError, setExpenseError] = useState('')
  const [amount, setAmount] = useState('')
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState<Category>('Food')
  const [spentOn, setSpentOn] = useState(workspace.trip.starts_on)
  const [paidBy, setPaidBy] = useState(user.id)
  const [dashboardError, setDashboardError] = useState('')
  const [demoPayments, setDemoPayments] = useState<TripPayment[]>([])
  const members: Member[] = workspace.members.map((member) => ({
    id: member.user_id,
    name: member.name,
    initials: member.initials,
    role: member.role === 'admin' ? 'Admin' : 'Member',
    activeFrom: member.active_from,
    activeUntil: member.active_until,
    color: member.color,
    upiId: member.upi_id,
  }))
  const stops = workspace.stops.map((stop) => ({
    city: stop.city,
    detail: stop.detail,
    date: stop.visit_date,
    mode: stop.transport,
    duration: stop.duration,
    icon: stop.icon,
    coordinates: stop.coordinates,
  }))
  const expenses: Expense[] = workspace.expenses.map((expense) => ({
    id: expense.id,
    title: expense.title,
    amountMinor: expense.amount_minor,
    paidBy: expense.paid_by_user_id,
    spentOn: expense.spent_on,
    category: expense.category as Category,
    splits: expense.splits,
  }))
  const activePayments = demoMode ? [...workspace.payments, ...demoPayments] : workspace.payments
  const memberWindows = members.map(({ id, activeFrom, activeUntil }) => ({ id, activeFrom, activeUntil }))

  const expenseBalances = computeBalances(members.map((member) => member.id), expenses)
  const balances = {
    ...expenseBalances,
    net: applyConfirmedPayments(expenseBalances.net, activePayments.map((payment) => ({
      payerId: payment.payer_user_id,
      payeeId: payment.payee_user_id,
      amountMinor: payment.amount_minor,
      status: payment.status,
    }))),
  }
  const transfers = simplifyDebts(balances.net)
  const totalSpent = expenses.reduce((sum, expense) => sum + expense.amountMinor, 0)
  const currentBalance = balances.net[user.id] ?? 0
  const eligibleOnDate = eligibleIds(memberWindows, spentOn)
  const isAdmin = members.some((member) => member.id === user.id && member.role === 'Admin')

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
    setPaidBy(user.id)
    setExpenseOpen(true)
  }

  async function addExpense(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amountMinor = parseMoney(amount)
    if (amountMinor === null || amountMinor <= 0) {
      setExpenseError('Enter an amount greater than ₹0.00 (up to 2 decimal places).')
      return
    }

    const participantIds = eligibleIds(memberWindows, spentOn)
    if (participantIds.length === 0) {
      setExpenseError('There are no eligible trip members for this date.')
      return
    }
    if (!participantIds.includes(paidBy)) {
      setExpenseError('Select a payer who was part of the trip on this date.')
      return
    }

    try {
      const shares = splitEqual(amountMinor, participantIds, crypto.randomUUID())
      const expense: Omit<Expense, 'id'> = {
        title: title.trim() || category,
        amountMinor,
        paidBy,
        spentOn,
        category,
        splits: Object.entries(shares).map(([memberId, shareMinor]) => ({ memberId, shareMinor })),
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
    expenses: 'Trip expenses',
    route: 'Your route',
    balances: 'Settle up',
    people: 'Your travel crew',
  }[activeTab]
  const currentUser = members.find((member) => member.id === user.id)
  const nextStop = stops[1] ?? stops[0]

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
            <small>{shortDate(workspace.trip.starts_on)} – {shortDate(workspace.trip.ends_on)}</small>
          </span>
          <ChevronDown size={16} />
        </button>

        <nav className="side-nav" aria-label="Trip sections">
          {navigation.map(({ id, label, icon: Icon }) => (
            <button
              className={`nav-item ${activeTab === id ? 'active' : ''}`}
              key={id}
              onClick={() => setActiveTab(id)}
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
            <strong>Good trips are shared</strong>
            <p>Bring your crew together and keep every rupee in sync.</p>
            <button type="button" onClick={() => setActiveTab('people')}>View your crew <ArrowUpRight size={14} /></button>
          </div>
          <div className="profile">
            <span className={`avatar ${currentUser?.color ?? 'violet'}`}>{currentUser?.initials ?? 'ME'}</span>
            <span><strong>{currentUser?.name ?? user.email}</strong><small>{isAdmin ? 'Trip admin' : 'Trip member'}</small></span>
          </div>
        </div>
      </aside>

      <main className="main-panel">
        <header className="topbar">
          <div className="breadcrumb"><button className="breadcrumb-link" onClick={onChangeTrip} type="button">My trips</button><span className="crumb-slash">/</span><strong>{workspace.trip.name}</strong></div>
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
                <button className="demo-top-action" onClick={onShowDemoSummary} type="button">Day 6 summary <ArrowUpRight size={14} /></button>
                <button className="demo-top-action secondary" onClick={onExitDemo} type="button">Exit demo</button>
              </>
            ) : (
              <button className="icon-button" type="button" aria-label="Sign out" onClick={() => void onSignOut().catch((error: unknown) => setDashboardError(error instanceof Error ? error.message : 'Could not sign out.'))}><LogOut size={17} /></button>
            )}
            <button className="icon-button" type="button" aria-label="Trip members" onClick={() => setActiveTab('people')}>
              <UsersRound size={18} />
            </button>
            <button className="top-avatars" type="button" onClick={() => setActiveTab('people')} aria-label="View trip members">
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
                  <strong>Rajasthan sample trip · Day 1–6</strong>
                  <p>Sample profile: {user.email}. Trip edits are disabled; payment controls only simulate actions in this browser.</p>
                </div>
                <button className="primary-button" onClick={onShowDemoSummary} type="button">View Day 6 summary <ArrowUpRight size={14} /></button>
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
            {!demoMode && <button className="primary-button add-expense-top" onClick={openExpenseForm} type="button">
              <Plus size={18} strokeWidth={2.5} /> Add expense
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
              <div className={`hero-balance ${currentBalance < 0 ? 'negative' : ''}`}>{signedMoney(currentBalance)}</div>
              <p className="hero-caption">
                {currentBalance > 0
                  ? `Your crew owes you ${formatMoney(currentBalance)} altogether.`
                  : currentBalance < 0
                    ? `You owe ${formatMoney(Math.abs(currentBalance))} to your crew.`
                    : 'You’re all square — nobody left behind.'}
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
              <div><span className="stat-label">Total spent</span><strong>{formatMoney(totalSpent)}</strong></div>
              <span className="stat-note">{expenses.length} expenses</span>
            </article>
            <article className="stat-card">
              <span className="stat-icon owed-icon"><ArrowDownLeft size={17} /></span>
              <div><span className="stat-label">You paid</span><strong>{formatMoney(balances.paid[user.id] ?? 0)}</strong></div>
              <span className="stat-note">so far</span>
            </article>
            <article className="stat-card">
              <span className="stat-icon crew-icon"><UsersRound size={17} /></span>
              <div><span className="stat-label">Your crew</span><strong>{members.length} people</strong></div>
              <span className="stat-note">all together</span>
            </article>
          </section>

          <div className="content-grid">
            <section className="primary-content">
              <div className="section-heading">
                <div>
                  <h2>{activeTab === 'expenses' ? 'Recent expenses' : pageHeading}</h2>
                  <p>{activeTab === 'expenses' ? 'Every shared moment, accounted for.' : sectionDescription(activeTab)}</p>
                </div>
              </div>

              {activeTab === 'expenses' && (
                <ExpenseList expenses={expenses} members={members} />
              )}
              {activeTab === 'route' && <RoutePanel stops={stops} isAdmin={isAdmin && !demoMode} onAddStop={onAddStop} />}
              {activeTab === 'balances' && (
                <BalancePanel
                  balances={balances}
                  transfers={transfers}
                  members={members}
                  payments={activePayments}
                  userId={user.id}
                  tripName={workspace.trip.name}
                  onReportPayment={onReportPayment}
                  onMarkPaymentReceived={onMarkPaymentReceived}
                  onRespondToPayment={respondToPayment}
                  onDemoPaymentAction={simulateDemoPayment}
                  demoMode={demoMode}
                />
              )}
              {activeTab === 'people' && (
                <PeoplePanel
                  members={members}
                  currentUserId={user.id}
                  isAdmin={isAdmin}
                  joinCode={workspace.trip.join_code}
                  requests={workspace.requests}
                  onUpdateUpiId={onUpdateUpiId}
                  onReviewRequest={onReviewRequest}
                  readOnly={demoMode}
                />
              )}
            </section>

            <aside className="right-rail">
              <section className="rail-card">
                <div className="rail-heading">
                  <div><h3>Next up</h3><span className="rail-overline">ON THE ITINERARY</span></div>
                  <button className="round-arrow" type="button" aria-label="View route" onClick={() => setActiveTab('route')}><ArrowUpRight size={16} /></button>
                </div>
                <div className="next-stop">
                  <div className="next-stop-date"><span>{nextStop?.date || 'NEXT'}</span><strong>{nextStop ? '→' : '—'}</strong></div>
                  <div className="next-stop-info"><strong>{nextStop ? `${nextStop.city} awaits` : 'Plan your route'}</strong><span>{nextStop?.detail || 'Add stops to your itinerary'}</span></div>
                  <span className="next-stop-emoji">{nextStop?.icon || '📍'}</span>
                </div>
                <div className="rail-route"><span /><span /><span /></div>
                <div className="rail-route-caption"><span>{stops[0]?.city || workspace.trip.name}</span><span>{stops.at(-1)?.city || 'Add a stop'}</span></div>
              </section>

              <section className="rail-card settle-card">
                <div className="rail-heading">
                  <div><h3>Settle simply</h3><span className="rail-overline">FEWER TRANSFERS, LESS FUSS</span></div>
                  <span className="settle-icon"><WalletCards size={17} /></span>
                </div>
                {transfers.length === 0 ? (
                  <div className="settled-state"><span><Check size={15} /></span>Everyone’s settled up</div>
                ) : (
                  <div className="settle-preview">
                    {transfers.slice(0, 2).map((transfer) => {
                      const from = members.find((member) => member.id === transfer.from)
                      const to = members.find((member) => member.id === transfer.to)
                      return <div className="transfer-row" key={`${transfer.from}-${transfer.to}`}><span>{from?.name.split(' ')[0]}</span><ArrowUpRight size={13} /><span>{to?.name.split(' ')[0]}</span><strong>{formatMoney(transfer.amountMinor)}</strong></div>
                    })}
                    <button className="text-button rail-link" type="button" onClick={() => setActiveTab('balances')}>See full plan <ArrowUpRight size={14} /></button>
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
          <button className={activeTab === id ? 'active' : ''} key={id} onClick={() => setActiveTab(id)} type="button">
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
              <div><span className="modal-overline">ADD TO THE TRIP</span><h2 id="expense-title">New expense</h2></div>
              <button className="icon-button close-modal" onClick={() => setExpenseOpen(false)} type="button" aria-label="Close"><X size={19} /></button>
            </div>
            <form onSubmit={addExpense}>
              <label className="field-label" htmlFor="expense-amount">How much?</label>
              <div className="amount-input-wrap"><span>₹</span><input autoFocus id="expense-amount" inputMode="decimal" onChange={(event) => setAmount(event.target.value)} placeholder="0.00" value={amount} /></div>
              <label className="field-label" htmlFor="expense-title-input">What was it for?</label>
              <input className="text-input" id="expense-title-input" onChange={(event) => setTitle(event.target.value)} placeholder="e.g. Dinner at the market" value={title} />
              <div className="form-two-col">
                <div><label className="field-label" htmlFor="expense-category">Category</label><select className="text-input" id="expense-category" onChange={(event) => setCategory(event.target.value as Category)} value={category}>{Object.keys(categoryIcon).map((item) => <option key={item} value={item}>{categoryIcon[item as Category]} {item}</option>)}</select></div>
                <div><label className="field-label" htmlFor="expense-date">Date</label><input className="text-input" id="expense-date" max={workspace.trip.ends_on} min={workspace.trip.starts_on} onChange={(event) => {
                  const nextDate = event.target.value
                  const eligible = eligibleIds(memberWindows, nextDate)
                  setSpentOn(nextDate)
                  if (!eligible.includes(paidBy) && eligible[0]) setPaidBy(eligible[0])
                }} type="date" value={spentOn} /></div>
              </div>
              <label className="field-label" htmlFor="expense-payer">Paid by</label>
              <select className="text-input" id="expense-payer" onChange={(event) => setPaidBy(event.target.value)} value={paidBy}>{members.filter((member) => eligibleIds(memberWindows, spentOn).includes(member.id)).map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}</select>
              <div className="split-summary">
                <span className="split-summary-icon"><UsersRound size={15} /></span>
                <span>Split equally between <strong>{eligibleOnDate.length} eligible {eligibleOnDate.length === 1 ? 'person' : 'people'}</strong></span>
              </div>
              {eligibleOnDate.length < members.length && <p className="eligibility-note">Members who joined after this date won’t be charged for this expense.</p>}
              {expenseError && <p className="form-error" role="alert">{expenseError}</p>}
              <button className="primary-button submit-expense" type="submit"><Plus size={18} /> Save expense</button>
            </form>
          </section>
        </div>
      )}
    </div>
  )
}

export function AccountInfoMenu({
  name,
  email,
  upiId,
  role,
}: {
  name: string
  email: string | null | undefined
  upiId?: string | null
  role?: string
}) {
  return (
    <details className="account-info-menu">
      <summary className="icon-button" aria-label="Show user information" title="User information">
        <UserRound size={17} />
      </summary>
      <div className="account-info-popover">
        <strong>Account information</strong>
        <dl>
          <dt>Name</dt><dd>{name}</dd>
          <dt>Email</dt><dd>{email || 'Not provided'}</dd>
          {role && <><dt>Trip role</dt><dd>{role}</dd></>}
          {upiId && <><dt>UPI ID</dt><dd>{upiId}</dd></>}
        </dl>
      </div>
    </details>
  )
}

function sectionDescription(tab: Tab) {
  if (tab === 'route') return 'Plan your stops and follow the route together.'
  if (tab === 'balances') return 'A clear picture of who owes what.'
  return 'The people who make the trip.'
}

function ExpenseList({ expenses, members }: { expenses: Expense[]; members: Member[] }) {
  const sortedExpenses = [...expenses].sort((a, b) => b.spentOn.localeCompare(a.spentOn))
  return (
    <div className="expense-list">
      {sortedExpenses.map((expense, index) => {
        const payer = members.find((member) => member.id === expense.paidBy)
        return (
          <article className="expense-row" key={expense.id}>
            <span className={`expense-category-icon category-${expense.category.toLowerCase()}`}>{categoryIcon[expense.category]}</span>
            <div className="expense-info"><strong>{expense.title}</strong><span>{expense.category} <i /> {shortDate(expense.spentOn)} <i /> Paid by {payer?.name.split(' ')[0]}</span></div>
            <div className="expense-amount"><strong>{formatMoney(expense.amountMinor)}</strong><span>{expense.splits.length} people</span></div>
            {index === 0 && <span className="new-indicator" aria-label="Newest expense" />}
          </article>
        )
      })}
    </div>
  )
}

function RoutePanel({
  stops,
  isAdmin,
  onAddStop,
}: {
  stops: {
    city: string
    detail: string
    date: string
    mode: string
    duration: string
    icon: string
    coordinates: [number, number] | null
  }[]
  isAdmin: boolean
  onAddStop: TripDashboardProps['onAddStop']
}) {
  const [city, setCity] = useState('')
  const [detail, setDetail] = useState('')
  const [visitDate, setVisitDate] = useState('')
  const [transport, setTransport] = useState('')
  const [duration, setDuration] = useState('')
  const [latitude, setLatitude] = useState('')
  const [longitude, setLongitude] = useState('')
  const [error, setError] = useState('')
  const mapStops = stops.filter((stop) => stop.coordinates !== null)
  const positions = useMemo(
    () => stops.flatMap((stop) => stop.coordinates ? [stop.coordinates] : []),
    [stops],
  )
  const selectedPosition = validCoordinatePair(latitude, longitude)

  async function submitStop(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const hasCoordinates = Boolean(latitude.trim() || longitude.trim())
    const coordinates = validCoordinatePair(latitude, longitude)
    if (hasCoordinates && !coordinates) {
      setError('Enter both valid coordinates or leave both blank.')
      return
    }
    try {
      await onAddStop({
        city,
        detail,
        visitDate,
        transport,
        duration,
        latitude: coordinates?.[0] ?? null,
        longitude: coordinates?.[1] ?? null,
      })
      setCity('')
      setDetail('')
      setVisitDate('')
      setTransport('')
      setDuration('')
      setLatitude('')
      setLongitude('')
      setError('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not add this stop.')
    }
  }

  return (
    <div className="route-panel">
      {positions.length > 0 && (
        <section className="route-map-card" aria-label="Trip route map">
          <div className="route-map-heading">
            <div><h3>Follow the route</h3><p>{stops[0]?.city} to {stops.at(-1)?.city} · {stops.length} stops</p></div>
            <span><MapPin size={14} /> Trip map</span>
          </div>
          <MapContainer
            aria-label={`Map showing the ${stops.length} stops on this trip`}
            center={positions[0] ?? defaultMapCenter}
            className="route-map"
            zoom={5}
            scrollWheelZoom={false}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <FitRouteMapToStops positions={positions} />
            {positions.length > 1 && <Polyline positions={positions} pathOptions={{ color: '#4b3fd6', weight: 4, opacity: 0.8 }} />}
            {mapStops.map((stop, index) => (
              <Marker
                icon={divIcon({
                  className: 'trip-map-marker',
                  html: `<span>${index + 1}</span>`,
                  iconAnchor: [15, 30],
                  iconSize: [30, 30],
                  popupAnchor: [0, -28],
                })}
                key={stop.city}
                position={stop.coordinates!}
              >
                <Popup><strong>{index + 1}. {stop.city}</strong><br />{stop.date} · {stop.detail}</Popup>
              </Marker>
            ))}
          </MapContainer>
        </section>
      )}
      {stops.length === 0 && <div className="route-empty">Your trip has no stops yet. {isAdmin ? 'Add your first stop below.' : 'Ask a trip admin to add stops.'}</div>}
      <div className="route-list">
        {stops.map((stop, index) => (
          <article className="route-stop" key={stop.city}>
            <div className={`route-marker ${index === 0 || index === stops.length - 1 ? 'endpoint' : ''}`}><span>{stop.icon}</span></div>
            {index < stops.length - 1 && <div className="route-connector" />}
            <div className="route-stop-copy"><div><strong>{stop.city}</strong><span className="route-date">{stop.date}</span></div><p>{stop.detail}</p>{stop.duration && <span className="route-mode">{stop.mode} · {stop.duration}</span>}</div>
          </article>
        ))}
      </div>
      {isAdmin && (
        <form className="add-stop-form" onSubmit={(event) => void submitStop(event)}>
          <h3>Add a route stop</h3>
          <div className="form-two-col">
            <div><label className="field-label" htmlFor="stop-city">City or place</label><input className="text-input" id="stop-city" maxLength={100} onChange={(event) => setCity(event.target.value)} required value={city} /></div>
            <div><label className="field-label" htmlFor="stop-date">Date or dates</label><input className="text-input" id="stop-date" onChange={(event) => setVisitDate(event.target.value)} placeholder="e.g. Dec 3–5" value={visitDate} /></div>
          </div>
          <label className="field-label" htmlFor="stop-detail">Details</label>
          <input className="text-input" id="stop-detail" onChange={(event) => setDetail(event.target.value)} placeholder="A short note about this stop" value={detail} />
          <div className="form-two-col">
            <div><label className="field-label" htmlFor="stop-transport">Transport</label><input className="text-input" id="stop-transport" onChange={(event) => setTransport(event.target.value)} placeholder="e.g. Train" value={transport} /></div>
            <div><label className="field-label" htmlFor="stop-duration">Travel time</label><input className="text-input" id="stop-duration" onChange={(event) => setDuration(event.target.value)} placeholder="e.g. 2h 30m" value={duration} /></div>
          </div>
          <div className="stop-location-picker">
            <div className="stop-location-heading">
              <span>Select a location <small>(optional)</small></span>
              <p>Click or tap the map to set the stop coordinates.</p>
            </div>
            <MapContainer
              aria-label="Choose the stop location by clicking on the map"
              center={selectedPosition ?? positions[0] ?? defaultMapCenter}
              className="stop-location-map"
              scrollWheelZoom={false}
              zoom={selectedPosition || positions.length > 0 ? 7 : 5}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <StopLocationMarker
                onSelect={(position) => {
                  setLatitude(String(Number(position[0].toFixed(6))))
                  setLongitude(String(Number(position[1].toFixed(6))))
                }}
                position={selectedPosition}
              />
            </MapContainer>
          </div>
          <div className="form-two-col">
            <div><label className="field-label" htmlFor="stop-latitude">Latitude (optional)</label><input className="text-input" id="stop-latitude" inputMode="decimal" onChange={(event) => setLatitude(event.target.value)} placeholder="e.g. 26.9124" value={latitude} /></div>
            <div><label className="field-label" htmlFor="stop-longitude">Longitude (optional)</label><input className="text-input" id="stop-longitude" inputMode="decimal" onChange={(event) => setLongitude(event.target.value)} placeholder="e.g. 75.7873" value={longitude} /></div>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button submit-expense" type="submit"><Plus size={17} /> Add stop</button>
        </form>
      )}
    </div>
  )
}

function FitRouteMapToStops({ positions }: { positions: [number, number][] }) {
  const map = useMap()
  useEffect(() => {
    if (positions.length === 1) {
      map.setView(positions[0], Math.max(map.getZoom(), 8))
    } else if (positions.length > 1) {
      map.fitBounds(positions, { padding: [28, 28] })
    }
  }, [map, positions])
  return null
}

function StopLocationMarker({
  position,
  onSelect,
}: {
  position: [number, number] | null
  onSelect: (position: [number, number]) => void
}) {
  const map = useMapEvents({
    click(event) {
      onSelect([event.latlng.lat, event.latlng.lng])
    },
  })
  const latitude = position?.[0]
  const longitude = position?.[1]

  useEffect(() => {
    if (latitude !== undefined && longitude !== undefined) {
      map.setView([latitude, longitude], Math.max(map.getZoom(), 8))
    }
  }, [latitude, longitude, map])

  return position ? (
    <Marker
      icon={divIcon({
        className: 'trip-map-marker',
        html: '<span>✓</span>',
        iconAnchor: [15, 30],
        iconSize: [30, 30],
      })}
      position={position}
    />
  ) : null
}

function BalancePanel({
  balances,
  transfers,
  members,
  payments,
  userId,
  tripName,
  onReportPayment,
  onMarkPaymentReceived,
  onRespondToPayment,
  onDemoPaymentAction,
  demoMode,
}: {
  balances: ReturnType<typeof computeBalances>
  transfers: ReturnType<typeof simplifyDebts>
  members: Member[]
  payments: TripPayment[]
  userId: string
  tripName: string
  onReportPayment: (payeeUserId: string, amountMinor: number) => Promise<void>
  onMarkPaymentReceived: (payerUserId: string, amountMinor: number) => Promise<void>
  onRespondToPayment: (paymentId: string, confirm: boolean) => Promise<void>
  onDemoPaymentAction: (transfer: Transfer) => void
  demoMode: boolean
}) {
  const [paymentError, setPaymentError] = useState('')
  const [busyPaymentId, setBusyPaymentId] = useState('')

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

  return (
    <div className="balance-list">
      {members.map((member) => {
        const net = balances.net[member.id] ?? 0
        return (
          <article className="balance-row" key={member.id}>
            <span className={`avatar ${member.color}`}>{member.initials}</span>
            <div className="balance-person"><strong>{member.name}{member.id === userId && <span className="you-badge">YOU</span>}</strong><span>Paid {formatMoney(balances.paid[member.id] ?? 0)} · Share {formatMoney(balances.consumed[member.id] ?? 0)}</span></div>
            <strong className={`balance-net ${net > 0 ? 'positive' : net < 0 ? 'negative' : ''}`}>{signedMoney(net)}</strong>
          </article>
        )
      })}
      <div className="settlement-plan">
        <div className="plan-title"><span><Check size={15} /></span><strong>Suggested settlement</strong><small>{transfers.length} {transfers.length === 1 ? 'transfer' : 'transfers'}</small></div>
        {transfers.length === 0 ? <p className="empty-settlement">Everyone is square. Nice work, crew.</p> : transfers.map((transfer) => {
          const from = members.find((member) => member.id === transfer.from)
          const to = members.find((member) => member.id === transfer.to)
          const canPay = transfer.from === userId
          const canReceive = transfer.to === userId
          const pendingPayment = payments.find((payment) =>
            payment.status === 'pending'
            && payment.payer_user_id === transfer.from
            && payment.payee_user_id === transfer.to)
          const receiveActionId = `receive-${transfer.from}-${transfer.to}`
          const paymentUrl = canPay && to?.upiId
            ? buildUpiPaymentUrl({
              payeeUpiId: to.upiId,
              payeeName: to.name,
              amountMinor: transfer.amountMinor,
              tripName,
            })
            : null
          return (
            <div className="plan-transfer" key={`${transfer.from}-${transfer.to}`}>
              <span>{from?.name.split(' ')[0]} pays {to?.name.split(' ')[0]}</span>
              <strong>{formatMoney(transfer.amountMinor)}</strong>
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
                        {busyPaymentId === pendingPayment.id ? 'Saving…' : 'Confirm received (demo)'}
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
                        Not received (demo)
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
                      Mark received (demo)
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
                    {busyPaymentId === receiveActionId ? 'Saving…' : 'Confirm received'}
                  </button>
                ) : (
                  <span className="payment-pending">Waiting for {to?.name.split(' ')[0] ?? 'recipient'} to confirm</span>
                )
              ) : canReceive ? (
                <button
                  className="payment-action-button"
                  disabled={busyPaymentId === receiveActionId}
                  onClick={() => void runPaymentAction(
                    receiveActionId,
                    () => onMarkPaymentReceived(transfer.from, transfer.amountMinor),
                  )}
                  type="button"
                >
                  {busyPaymentId === receiveActionId ? 'Saving…' : 'Mark received'}
                </button>
              ) : canPay ? (
                  <>
                    {paymentUrl
                      ? <a className="pay-now-button" href={paymentUrl}>Pay now <ArrowUpRight size={14} /></a>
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
                      {busyPaymentId === `report-${transfer.from}-${transfer.to}` ? 'Saving…' : 'I’ve paid'}
                    </button>
                  </>
              ) : null}
            </div>
          )
        })}
        {!demoMode && transfers.some((transfer) => transfer.from === userId) && (
          <p className="payment-disclaimer">Pay now opens a UPI app with the amount filled in. After you send it, select “I’ve paid”; the recipient must confirm it before balances update. TripSplit does not verify bank transactions.</p>
        )}
        {!demoMode && transfers.some((transfer) => transfer.to === userId) && (
          <p className="payment-disclaimer">Mark a transfer received only after checking your UPI app or bank. This manual confirmation updates the group balance; TripSplit cannot verify the transaction.</p>
        )}
      </div>
      {paymentError && <p className="form-error payment-error" role="alert">{paymentError}</p>}
      {payments.length > 0 && (
        <section className="payment-history" aria-label="Payment activity">
          <h3>Payment activity</h3>
          {payments.map((payment) => {
            const payer = members.find((member) => member.id === payment.payer_user_id)
            const payee = members.find((member) => member.id === payment.payee_user_id)
            const isPayee = payment.payee_user_id === userId
            const actionId = `review-${payment.id}`
            return (
              <article className="payment-history-row" key={payment.id}>
                <div className="payment-history-summary">
                  <strong>{payer?.name ?? 'Former member'} → {payee?.name ?? 'Former member'}</strong>
                  <span>{formatMoney(payment.amount_minor)}</span>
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
                          {busyPaymentId === actionId ? 'Saving…' : 'Confirm received'}
                        </button>
                        <button
                          className="payment-action-button secondary"
                          disabled={busyPaymentId === actionId}
                          onClick={() => void runPaymentAction(actionId, () => onRespondToPayment(payment.id, false))}
                          type="button"
                        >
                          Not received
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
    </div>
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
  readOnly,
}: {
  members: Member[]
  currentUserId: string
  isAdmin: boolean
  joinCode: string
  requests: TripWorkspace['requests']
  onUpdateUpiId: TripDashboardProps['onUpdateUpiId']
  onReviewRequest: TripDashboardProps['onReviewRequest']
  readOnly: boolean
}) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const [upiId, setUpiId] = useState(() => members.find((member) => member.id === currentUserId)?.upiId ?? '')
  const [upiSaved, setUpiSaved] = useState(false)
  const [savingUpiId, setSavingUpiId] = useState(false)

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(joinCode)
      setCopied(true)
      setError('')
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Could not copy the code. Select and copy it manually.')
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
          <strong>Sample members and join dates</strong>
          <p>This demonstration profile has no active invite code or payment account.</p>
        </section>
      ) : (
        <>
          <section className="upi-settings-card">
            <div>
              <strong>Your UPI ID <small>(optional)</small></strong>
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
            <div><span className="rail-overline">INVITE PEOPLE TO THIS TRIP</span><strong>{joinCode}</strong><p>Share this code. New people must be approved by a trip admin.</p></div>
            <button className="primary-button" onClick={() => void copyCode()} type="button">{copied ? <CopyCheck size={16} /> : <Copy size={16} />}{copied ? 'Copied' : 'Copy code'}</button>
          </section>
        </>
      )}
      {members.map((member) => (
        <article className="person-row" key={member.id}>
          <span className={`avatar ${member.color}`}>{member.initials}</span>
          <div className="person-info">
            <strong>{member.name}{member.id === currentUserId && <span className="you-badge">YOU</span>}</strong>
            <span>{member.role} · Joined {shortDate(member.activeFrom)}</span>
            {member.upiId && <small className="person-upi-id">{member.upiId}</small>}
          </div>
          <span className="member-status"><span /> Active</span>
        </article>
      ))}
      {isAdmin && requests.length > 0 && (
        <section className="join-requests">
          <div className="join-requests-heading"><strong>Join requests</strong><span>{requests.length} pending</span></div>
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
