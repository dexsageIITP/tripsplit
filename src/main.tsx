import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import './index.css'
import AuthApp from './AuthApp.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthApp />
    <Analytics />
  </StrictMode>,
)
