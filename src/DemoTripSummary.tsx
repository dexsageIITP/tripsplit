import { ArrowLeft, ArrowUpRight, Check, Home, WalletCards } from 'lucide-react'
import { formatMoney } from './lib/money'
import { demoProfile, demoWorkspace, getDemoSummary } from './lib/demo-data'

export default function DemoTripSummary({
  onBack,
  onExit,
}: {
  onBack: () => void
  onExit: () => void
}) {
  const summary = getDemoSummary()
  const maxCategory = Math.max(...summary.categoryTotals.map(({ totalMinor }) => totalMinor), 1)
  const maxDay = Math.max(...summary.dayTotals.map(({ totalMinor }) => totalMinor), 1)

  return (
    <div className="demo-summary-page">
      <header className="demo-summary-topbar">
        <a className="brand" href="/" aria-label="TripSplit home">
          <span className="brand-mark"><WalletCards size={21} strokeWidth={2.2} /></span>
          <span>trip<span className="brand-light">split</span></span>
        </a>
        <div className="demo-summary-actions">
          <span className="demo-readonly-pill">Illustrative · read-only</span>
          <button className="secondary-button" onClick={onBack} type="button"><ArrowLeft size={15} /> Back to trip</button>
          <button className="secondary-button" onClick={onExit} type="button"><Home size={15} /> Home</button>
        </div>
      </header>

      <main className="demo-summary-content">
        <div className="demo-summary-heading">
          <div className="eyebrow">DAY 6 · TRIP WRAP-UP</div>
          <h1>{demoWorkspace.trip.name} Summary<span className="title-period">.</span></h1>
          <p>Demo profile: {demoProfile.name} ({demoProfile.email}) · Dec 1–6, 2026</p>
        </div>

        <section className="demo-summary-stats" aria-label="Trip summary totals">
          <article className="demo-summary-stat">
            <span>Total trip spend</span>
            <strong>{formatMoney(summary.totalSpent)}</strong>
            <small>{demoWorkspace.expenses.length} sample expenses</small>
          </article>
          <article className="demo-summary-stat">
            <span>Travelers</span>
            <strong>{demoWorkspace.members.length}</strong>
            <small>Neha joined on Day 4</small>
          </article>
          <article className="demo-summary-stat">
            <span>Suggested transfers</span>
            <strong>{summary.transfers.length}</strong>
            <small>No payment is made in demo mode</small>
          </article>
        </section>

        <div className="demo-summary-grid">
          <section className="demo-summary-card">
            <div className="demo-summary-card-heading">
              <div><h2>Spend by Person</h2><p>Each traveler’s eligible share of expenses</p></div>
            </div>
            <div className="demo-person-spend-list">
              {demoWorkspace.members.map((member) => {
                const spent = summary.balances.consumed[member.user_id] ?? 0
                return (
                  <div className="demo-person-spend-row" key={member.user_id}>
                    <span className={`avatar ${member.color}`}>{member.initials}</span>
                    <span className="demo-person-spend-name">{member.name}</span>
                    <strong>{formatMoney(spent)}</strong>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="demo-summary-card">
            <div className="demo-summary-card-heading">
              <div><h2>Spend by Category</h2><p>Sample expenses grouped by type</p></div>
            </div>
            <div className="demo-category-chart">
              {summary.categoryTotals.map(({ category, totalMinor }) => (
                <div className="demo-category-row" key={category}>
                  <div><span>{category}</span><strong>{formatMoney(totalMinor)}</strong></div>
                  <span className="demo-category-track"><span style={{ width: `${totalMinor / maxCategory * 100}%` }} /></span>
                </div>
              ))}
            </div>
          </section>

          <section className="demo-summary-card demo-day-card">
            <div className="demo-summary-card-heading">
              <div><h2>Spend by Day</h2><p>Days without recorded expenses remain at zero</p></div>
            </div>
            <div className="demo-day-chart" role="img" aria-label="Daily spending chart from Day 1 to Day 6">
              {summary.dayTotals.map(({ day, totalMinor }) => (
                <div className="demo-day-column" key={day}>
                  <strong>{totalMinor > 0 ? formatMoney(totalMinor) : '—'}</strong>
                  <span className="demo-day-track"><span style={{ height: `${totalMinor / maxDay * 100}%` }} /></span>
                  <small>Day {day}</small>
                </div>
              ))}
            </div>
          </section>

          <section className="demo-summary-card">
            <div className="demo-summary-card-heading">
              <div><h2>Minimized Settlement</h2><p>Transfers calculated from net balances</p></div>
            </div>
            <div className="demo-summary-transfers">
              {summary.transfers.map((transfer) => {
                const payer = demoWorkspace.members.find((member) => member.user_id === transfer.from)
                const payee = demoWorkspace.members.find((member) => member.user_id === transfer.to)
                return (
                  <div className="demo-summary-transfer" key={`${transfer.from}-${transfer.to}`}>
                    <span>{payer?.name.split(' ')[0]}</span>
                    <ArrowUpRight size={15} />
                    <span>{payee?.name.split(' ')[0]}</span>
                    <strong>{formatMoney(transfer.amountMinor)}</strong>
                  </div>
                )
              })}
              <p className="demo-summary-note"><Check size={14} /> These are suggestions only. TripSplit does not send or verify payments.</p>
            </div>
          </section>
        </div>

        <section className="demo-summary-explanation">
          <strong>Why Neha’s Share Is Lower</strong>
          <p>The Jaipur hotel and Day 2 dinner happened before Neha joined on Day 4, so she is not included in either split. She shares the Day 4 scooter rental with all four travelers.</p>
        </section>
      </main>
    </div>
  )
}
