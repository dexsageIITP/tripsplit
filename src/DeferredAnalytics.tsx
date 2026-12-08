import { lazy, Suspense, useEffect, useState } from 'react'

const Analytics = lazy(() => import('@vercel/analytics/react').then(({ Analytics: Component }) => ({ default: Component })))

export default function DeferredAnalytics() {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    type IdleWindow = Window & {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
      cancelIdleCallback?: (handle: number) => void
    }
    const idleWindow = window as IdleWindow
    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(() => setReady(true), { timeout: 1800 })
      return () => idleWindow.cancelIdleCallback?.(handle)
    }
    const handle = window.setTimeout(() => setReady(true), 900)
    return () => window.clearTimeout(handle)
  }, [])

  return ready ? <Suspense fallback={null}><Analytics /></Suspense> : null
}
