import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import AuthApp from './AuthApp.tsx'
import DeferredAnalytics from './DeferredAnalytics.tsx'

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined)
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthApp />
    <DeferredAnalytics />
  </StrictMode>,
)
