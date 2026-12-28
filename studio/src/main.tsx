import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/preactGaps'
import './index.css'
import { StudioRouter } from './app/AppRoutes'
import { AppProviders } from './app/providers'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppProviders>
      <StudioRouter />
    </AppProviders>
  </StrictMode>,
)
