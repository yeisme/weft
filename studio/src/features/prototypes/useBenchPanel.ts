import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { useElementWidth } from '../../components/ui/useElementWidth'
import { benchLayout, PANEL_WIDTH } from './workbenchLayout'

/** The panel beside the picture: whether it is there, how wide it is, and pulling it wider. */
export function useBenchPanel(playing: boolean) {
  const [measureRef, width] = useElementWidth<HTMLDivElement>()
  const [wanted, setWanted] = useState<boolean | null>(null)
  const [panelWidth, setPanelWidth] = useState<number>(PANEL_WIDTH.initial)
  const [held, setHeld] = useState(false)
  const layout = benchLayout({ width, wanted, playing, panelWidth })
  const over = layout.panel === 'over'

  // Over the picture it is something that is put away again, with Escape like everything of that kind.
  useEffect(() => {
    if (!over) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setWanted(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [over])

  const resize = (next: number) => setPanelWidth(Math.min(layout.panelMax, Math.max(PANEL_WIDTH.min, next)))
  const hold = (event: ReactPointerEvent<HTMLElement>) => {
    event.preventDefault()
    const from = event.clientX
    const was = layout.panelWidth
    const max = layout.panelMax
    setHeld(true)
    const onMove = (e: PointerEvent) => setPanelWidth(Math.min(max, Math.max(PANEL_WIDTH.min, was + from - e.clientX)))
    const onEnd = () => {
      setHeld(false)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onEnd)
      window.removeEventListener('pointercancel', onEnd)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onEnd)
    window.addEventListener('pointercancel', onEnd)
  }

  return { measureRef, width, layout, held, hold, resize, hide: () => setWanted(false), toggle: () => setWanted(layout.panel === 'away') }
}
