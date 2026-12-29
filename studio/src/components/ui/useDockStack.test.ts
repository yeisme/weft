import { describe, expect, it } from 'vitest'
import { calculateDockStack } from './useDockStack'

const baseInput = {
  stageWidth: 1280,
  selectedCount: 2,
  inspectorPinned: false,
  hasTrack: true,
  sheetOpen: false,
}

describe('calculateDockStack', () => {
  it('keeps the desktop stack above the agent and player', () => {
    const layout = calculateDockStack({ isMobile: false, ...baseInput })

    expect(layout.batchDock).toMatchObject({ offset: 'above-agent', className: 'bottom-[var(--composer-clear,100px)] z-[var(--z-batch-dock)]' })
    expect(layout.miniPlayer).toMatchObject({ liftForAgentBar: true, island: false })
    expect(layout.toastViewport).toMatchObject({ from: 'top', className: 'top-16 right-4 z-[var(--z-toast)]' })

    const pinned = calculateDockStack({ isMobile: false, ...baseInput, inspectorPinned: true })
    expect(pinned.miniPlayer.liftForAgentBar).toBe(false)
    expect(pinned.toastViewport.from).toBe('top')
  })

  it('uses the compact desktop island lane when the player and batch dock coexist', () => {
    const layout = calculateDockStack({ isMobile: false, ...baseInput, stageWidth: 1024 })

    expect(layout.batchDock).toMatchObject({ offset: 'above-player', className: 'bottom-[10rem] z-[var(--z-batch-dock)]' })
    expect(layout.miniPlayer.island).toBe(true)
    expect(layout.toastViewport.from).toBe('top')
  })

  it('keeps mobile batch and toast surfaces above the mobile player lane', () => {
    const layout = calculateDockStack({ isMobile: true, ...baseInput })

    expect(layout.agentBar.visible).toBe(false)
    expect(layout.batchDock).toMatchObject({ offset: 'above-player', className: 'bottom-[84px] z-[var(--z-batch-dock)]' })
    expect(layout.toastViewport.className).toContain('+96px)')
  })
})
