import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../index.css'
import { CapsuleApp } from './CapsuleApp'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CapsuleApp />
  </StrictMode>,
)
