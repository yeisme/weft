import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../../app/preactGaps'
import '../../index.css'
import { CapsuleApp } from './CapsuleApp'
import { applyThemeToDocument, applyReducedMotionToDocument, applyFontPairingToDocument, useUIStore } from '../../state/ui'
import './capsule.css'

const { theme, fontPairing, reducedMotion } = useUIStore.getState()
applyThemeToDocument(theme)
applyReducedMotionToDocument(reducedMotion)
applyFontPairingToDocument(fontPairing)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <CapsuleApp />
  </StrictMode>,
)
