import { describe, expect, it } from 'vitest'
import { benchLayout, fitDevice, isDevice, PANEL_BESIDE_MIN, PANEL_WIDTH, PICTURE_MIN } from './workbenchLayout'

const at = (over: Partial<Parameters<typeof benchLayout>[0]>) => benchLayout({ width: 1200, wanted: null, panelWidth: PANEL_WIDTH.initial, ...over })

describe('the room of the bench', () => {
  it('has the panel beside the picture, and over it where there is no room', () => {
    expect(at({ width: PANEL_BESIDE_MIN })).toMatchObject({ narrow: false, panel: 'beside' })
    expect(at({ width: PANEL_BESIDE_MIN - 1 })).toMatchObject({ narrow: true, panel: 'away' })
    expect(at({ width: 390, wanted: true })).toMatchObject({ narrow: true, panel: 'over' })
  })

  it('puts the panel away when asked, and always while the prototype is played', () => {
    expect(at({ wanted: false }).panel).toBe('away')
    expect(at({ wanted: true, playing: true }).panel).toBe('away')
  })

  it('never lets the panel take what the picture needs', () => {
    for (const width of [720, 760, 800, 900, 1200, 1800]) {
      const { panelWidth, panelMax } = at({ width, panelWidth: 999 })
      expect(panelWidth).toBe(panelMax)
      expect(width - panelWidth).toBeGreaterThanOrEqual(PICTURE_MIN)
      expect(panelWidth).toBeGreaterThanOrEqual(PANEL_WIDTH.min)
    }
  })

  it('takes a width it does not know as plenty', () => {
    expect(at({ width: 0 })).toMatchObject({ narrow: false, panel: 'beside', panelWidth: PANEL_WIDTH.initial })
    expect(at({ width: Number.NaN }).panel).toBe('beside')
  })
})

describe('the size of a screen', () => {
  it('fills the room on a desktop, but is never narrower than one', () => {
    expect(fitDevice('desktop', { width: 1300, height: 700 })).toEqual({ width: 1300, height: 700, scale: 1 })
    const small = fitDevice('desktop', { width: 768, height: 600 })
    expect(small).toEqual({ width: 1024, height: 800, scale: 0.75 })
  })

  it('is as wide as a phone or a tablet and no higher', () => {
    expect(fitDevice('mobile', { width: 900, height: 1000 })).toEqual({ width: 390, height: 844, scale: 1 })
    expect(fitDevice('mobile', { width: 900, height: 600 })).toEqual({ width: 390, height: 600, scale: 1 })
    expect(fitDevice('tablet', { width: 417, height: 500 })).toEqual({ width: 834, height: 1000, scale: 0.5 })
  })

  it('is drawn in full where nothing is measured', () => {
    expect(fitDevice('mobile', { width: 0, height: 0 })).toEqual({ width: 390, height: 844, scale: 1 })
  })

  it('knows the three things there are to look at it on', () => {
    expect(['desktop', 'tablet', 'mobile', 'watch', undefined].map(isDevice)).toEqual([true, true, true, false, false])
  })
})
