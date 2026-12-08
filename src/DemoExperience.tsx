import { useState } from 'react'
import App from './App'
import DemoTripSummary from './DemoTripSummary'
import { demoProfile, demoWorkspace } from './lib/demo-data'

const rejectDemoWrite = async () => {
  throw new Error('This public demonstration is read-only. Sign in to make changes.')
}

export default function DemoExperience({ onExit }: { onExit: () => void }) {
  const [showSummary, setShowSummary] = useState(false)

  if (showSummary) {
    return <DemoTripSummary onBack={() => setShowSummary(false)} onExit={onExit} />
  }

  return (
    <App
      demoMode
      onAddExpense={rejectDemoWrite}
      onAddStop={rejectDemoWrite}
      onChangeTrip={onExit}
      onLeaveTrip={rejectDemoWrite}
      onExitDemo={onExit}
      onRefresh={rejectDemoWrite}
      onReportPayment={rejectDemoWrite}
      onRespondToPayment={rejectDemoWrite}
      onReviewRequest={rejectDemoWrite}
      onUpdateTripSettings={rejectDemoWrite}
      onUpdateTripStop={rejectDemoWrite}
      onDeleteTripStop={rejectDemoWrite}
      onReorderTripStops={rejectDemoWrite}
      onSetMemberActiveUntil={rejectDemoWrite}
      onCloseTrip={rejectDemoWrite}
      onShowDemoSummary={() => setShowSummary(true)}
      onSignOut={rejectDemoWrite}
      onUpdateUpiId={rejectDemoWrite}
      refreshing={false}
      user={{
        id: demoProfile.id,
        email: demoProfile.email,
        user_metadata: { full_name: demoProfile.name },
      }}
      workspace={demoWorkspace}
    />
  )
}
