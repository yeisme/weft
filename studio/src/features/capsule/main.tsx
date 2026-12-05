import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import '../../index.css'
import { queryClient } from '../../state/queryClient'
import { CapsuleApp } from './CapsuleApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <CapsuleApp />
    </QueryClientProvider>
  </StrictMode>,
)
