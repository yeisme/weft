import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './viewer.css'
import { codeFromAddress, firstTheme, Viewer } from './app'

// Set before the first paint, so that a dark computer is not shown a white page first.
document.documentElement.dataset.theme = firstTheme()
createRoot(document.getElementById('root')!).render(<StrictMode><Viewer linked={codeFromAddress()} /></StrictMode>)
