import { describe, expect, it } from 'vitest'
import {
  INSPECTOR_WIDTH,
  PREVIEW_MIN_WIDTH,
  RESIZER_WIDTH,
  SCREENS_WIDTH,
  SHEET_GUTTER,
  WORKBENCH_MEDIUM_MIN,
  WORKBENCH_WIDE_MIN,
  previewWidthFor,
  resolveWorkbenchLayout,
  workbenchModeFor,
  type WorkbenchLayoutInput,
} from './workbenchLayout'

const base: WorkbenchLayoutInput = {
  width: 1400,
  hasScreen: true,
  playMode: false,
  screensIntent: null,
  inspectorIntent: null,
  screensWidth: SCREENS_WIDTH.initial,
  inspectorWidth: INSPECTOR_WIDTH.initial,
}
const resolve = (over: Partial<WorkbenchLayoutInput>) => resolveWorkbenchLayout({ ...base, ...over })

describe('workbenchModeFor', () => {
  it('switches shape at 1100 and 760 and treats an unknown width as wide', () => {
    expect(workbenchModeFor(WORKBENCH_WIDE_MIN)).toBe('wide')
    expect(workbenchModeFor(WORKBENCH_WIDE_MIN - 1)).toBe('medium')
    expect(workbenchModeFor(WORKBENCH_MEDIUM_MIN)).toBe('medium')
    expect(workbenchModeFor(WORKBENCH_MEDIUM_MIN - 1)).toBe('narrow')
    expect(workbenchModeFor(0)).toBe('wide')
    expect(workbenchModeFor(Number.NaN)).toBe('wide')
  })
})

describe('resolveWorkbenchLayout', () => {
  it('wide: three inline panes at their preferred widths and no screen picker', () => {
    const layout = resolve({ width: 1224 })
    expect(layout).toMatchObject({
      mode: 'wide',
      screens: 'inline',
      inspector: 'inline',
      screensWidth: 188,
      inspectorWidth: 296,
      showScreenPicker: false,
    })
    // the owner's drawer-collapsed case: 188 | preview | 296
    expect(previewWidthFor(1224, layout)).toBe(1224 - 188 - 296 - 2 * RESIZER_WIDTH)
  })

  it('medium: the rail collapses into the header picker; the inspector stays inline', () => {
    const layout = resolve({ width: 884 })
    expect(layout).toMatchObject({ mode: 'medium', screens: 'hidden', inspector: 'inline', showScreenPicker: true })
    // default drawer (340) at 1440: the preview gets everything the inspector leaves, not 310px
    expect(previewWidthFor(884, layout)).toBe(884 - 296 - RESIZER_WIDTH)
  })

  it('medium: an expanded rail is inline while the preview keeps its minimum, else a sheet', () => {
    const roomy = resolve({ width: 884, screensIntent: true })
    expect(roomy.screens).toBe('inline')
    expect(previewWidthFor(884, roomy)).toBeGreaterThanOrEqual(PREVIEW_MIN_WIDTH)

    // 770px: rail (min 160) + inspector (min 256) + 2 handles would leave < 360 for the preview
    const cramped = resolve({ width: 770, screensIntent: true })
    expect(cramped.screens).toBe('sheet')
    expect(cramped.inspector).toBe('inline')
    expect(previewWidthFor(770, cramped)).toBeGreaterThanOrEqual(PREVIEW_MIN_WIDTH)
  })

  it('narrow: closed by default; the inspector opens as a sheet and leaves a scrim gutter', () => {
    const closed = resolve({ width: 544 })
    expect(closed).toMatchObject({ mode: 'narrow', screens: 'hidden', inspector: 'hidden', showScreenPicker: true })
    expect(previewWidthFor(544, closed)).toBe(544)

    const open = resolve({ width: 544, inspectorIntent: true })
    expect(open.inspector).toBe('sheet')
    expect(open.inspectorWidth).toBe(296)
    expect(previewWidthFor(544, open)).toBe(544) // a sheet overlays, it never takes preview width

    const tiny = resolve({ width: 320, inspectorIntent: true })
    expect(tiny.inspectorWidth).toBe(320 - SHEET_GUTTER)
  })

  it('narrow: an expanded rail is a sheet', () => {
    expect(resolve({ width: 600, screensIntent: true }).screens).toBe('sheet')
  })

  it('an explicit intent overrides the automatic default in every mode', () => {
    expect(resolve({ width: 1400, screensIntent: false }).screens).toBe('hidden')
    expect(resolve({ width: 1400, inspectorIntent: false }).inspector).toBe('hidden')
    expect(resolve({ width: 900, inspectorIntent: false }).inspector).toBe('hidden')
    expect(resolve({ width: 900, inspectorIntent: false }).inspectorOpen).toBe(false)
  })

  it('play mode hides both panes but keeps the resolved intent for the toggles', () => {
    const layout = resolve({ width: 1400, playMode: true })
    expect(layout).toMatchObject({ screens: 'hidden', inspector: 'hidden', screensOpen: true, inspectorOpen: true })
  })

  it('has no inspector without a screen', () => {
    expect(resolve({ width: 1400, hasScreen: false }).inspector).toBe('hidden')
  })

  it('squeezes the panes proportionally, never below their minimums, to protect the preview', () => {
    // both dragged to their maximum, then the drawer widens until the workbench is 1100px
    const layout = resolve({ width: 1100, screensWidth: SCREENS_WIDTH.max, inspectorWidth: INSPECTOR_WIDTH.max })
    expect(layout.screensWidth).toBeGreaterThanOrEqual(SCREENS_WIDTH.min)
    expect(layout.inspectorWidth).toBeGreaterThanOrEqual(INSPECTOR_WIDTH.min)
    expect(layout.screensWidth).toBeLessThan(SCREENS_WIDTH.max)
    expect(layout.inspectorWidth).toBeLessThan(INSPECTOR_WIDTH.max)
    expect(previewWidthFor(1100, layout)).toBeGreaterThanOrEqual(PREVIEW_MIN_WIDTH)
  })

  it('keeps the preview at >= 360px for every inline layout from 760px up (both panes open)', () => {
    for (let width = WORKBENCH_MEDIUM_MIN; width <= 2200; width += 7) {
      for (const [screensWidth, inspectorWidth] of [
        [SCREENS_WIDTH.min, INSPECTOR_WIDTH.min],
        [SCREENS_WIDTH.initial, INSPECTOR_WIDTH.initial],
        [SCREENS_WIDTH.max, INSPECTOR_WIDTH.max],
      ]) {
        const layout = resolve({ width, screensIntent: true, inspectorIntent: true, screensWidth, inspectorWidth })
        expect(previewWidthFor(width, layout), `width ${width} (${screensWidth}/${inspectorWidth})`).toBeGreaterThanOrEqual(
          PREVIEW_MIN_WIDTH,
        )
        if (layout.screens === 'inline') {
          expect(layout.screensWidth).toBeGreaterThanOrEqual(SCREENS_WIDTH.min)
          expect(layout.screensWidth).toBeLessThanOrEqual(layout.screensMax)
        }
        if (layout.inspector === 'inline') {
          expect(layout.inspectorWidth).toBeGreaterThanOrEqual(INSPECTOR_WIDTH.min)
          expect(layout.inspectorWidth).toBeLessThanOrEqual(layout.inspectorMax)
        }
      }
    }
  })

  it('reports the largest width a pane may be dragged to without squeezing the preview', () => {
    const layout = resolve({ width: 1100 })
    // 1100 - 360 (preview) - 2 handles - current inspector (296) = 432, capped at the rail maximum
    expect(layout.screensMax).toBe(SCREENS_WIDTH.max)
    // 1100 - 360 - 12 - current rail (188) = 540, capped at the inspector maximum
    expect(layout.inspectorMax).toBe(INSPECTOR_WIDTH.max)
    const tight = resolve({ width: 900, screensIntent: true })
    expect(tight.screensMax + tight.inspectorWidth + 2 * RESIZER_WIDTH + PREVIEW_MIN_WIDTH).toBeLessThanOrEqual(900)
  })
})
