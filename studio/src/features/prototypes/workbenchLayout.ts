/**
 * Container-aware pane layout for the prototype workbench.
 *
 * The workbench does not live in the window: it gets the window minus the left rail and the right
 * drawer (default 340px, resizable up to 680px), so Tailwind's viewport breakpoints and
 * `window.innerWidth` over-estimate the room by 300-700px. The page measures its own width (see
 * `useElementWidth`) and feeds it to {@link resolveWorkbenchLayout}, which is pure so it can be
 * tested without a layout engine.
 *
 *   wide    >= 1100px  three inline panes: screens rail | preview | inspector
 *   medium  760-1100   the screens rail collapses (the header gets a compact screen picker); an
 *                      expanded rail is inline only when the preview keeps >= 360px, else a sheet
 *   narrow  < 760      the inspector becomes an overlay sheet toggled by the header Tweaks button
 */

export type WorkbenchMode = 'wide' | 'medium' | 'narrow'
export type PanePresentation = 'inline' | 'sheet' | 'hidden'

/** Container widths (px) at which the workbench changes shape. */
export const WORKBENCH_WIDE_MIN = 1100
export const WORKBENCH_MEDIUM_MIN = 760
/** The preview never gets less than this while panes are inline. */
export const PREVIEW_MIN_WIDTH = 360
/** Width of a drag handle between panes (`w-1.5`). */
export const RESIZER_WIDTH = 6
/** Sheets leave this much of the workbench visible (and clickable as a scrim) beside them. */
export const SHEET_GUTTER = 40

export const SCREENS_WIDTH = { min: 160, max: 300, initial: 188 } as const
export const INSPECTOR_WIDTH = { min: 256, max: 460, initial: 296 } as const

export interface WorkbenchLayoutInput {
  /** Measured workbench width in px. Non-finite or <= 0 means "unknown" and is treated as wide. */
  width: number
  hasScreen: boolean
  playMode: boolean
  /** `null` = automatic: the screens rail is open only in wide mode. */
  screensIntent: boolean | null
  /** `null` = automatic: the inspector is open except in narrow mode. */
  inspectorIntent: boolean | null
  /** The user's preferred (dragged) widths. */
  screensWidth: number
  inspectorWidth: number
}

export interface WorkbenchLayout {
  mode: WorkbenchMode
  screens: PanePresentation
  inspector: PanePresentation
  /** Effective rail widths in px: shrunk to keep the preview >= 360px, or the sheet width. */
  screensWidth: number
  inspectorWidth: number
  /** Largest width each inline pane may be dragged to without squeezing the preview below 360px. */
  screensMax: number
  inspectorMax: number
  /** The resolved open intent (before play mode / missing-screen masking): what a toggle flips. */
  screensOpen: boolean
  inspectorOpen: boolean
  /** The header shows a compact screen picker whenever the rail is not part of the wide layout. */
  showScreenPicker: boolean
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function workbenchModeFor(width: number): WorkbenchMode {
  if (!Number.isFinite(width) || width <= 0) return 'wide'
  if (width >= WORKBENCH_WIDE_MIN) return 'wide'
  if (width >= WORKBENCH_MEDIUM_MIN) return 'medium'
  return 'narrow'
}

/** Sheet width: the requested pane width, but never so wide that no scrim is left to click. */
function sheetWidth(requested: number, bounds: { min: number; max: number }, width: number): number {
  const wanted = clamp(requested, bounds.min, bounds.max)
  if (!Number.isFinite(width) || width <= 0) return wanted
  return Math.max(0, Math.min(wanted, width - SHEET_GUTTER))
}

export function resolveWorkbenchLayout(input: WorkbenchLayoutInput): WorkbenchLayout {
  const { width, hasScreen, playMode, screensIntent, inspectorIntent } = input
  const known = Number.isFinite(width) && width > 0
  const mode = workbenchModeFor(width)

  const screensOpen = screensIntent ?? mode === 'wide'
  const inspectorOpen = inspectorIntent ?? mode !== 'narrow'
  const screensWanted = !playMode && screensOpen
  const inspectorWanted = !playMode && hasScreen && inspectorOpen

  const preferredScreens = clamp(input.screensWidth, SCREENS_WIDTH.min, SCREENS_WIDTH.max)
  const preferredInspector = clamp(input.inspectorWidth, INSPECTOR_WIDTH.min, INSPECTOR_WIDTH.max)

  // The inspector is inline in wide and medium mode; only narrow mode turns it into a sheet.
  const inspector: PanePresentation = !inspectorWanted ? 'hidden' : mode === 'narrow' ? 'sheet' : 'inline'

  // The rail is inline when the wide layout is active, or when an explicitly expanded rail still
  // leaves the preview its minimum even with both panes at their narrowest.
  let screens: PanePresentation = 'hidden'
  if (screensWanted) {
    if (mode === 'wide' || !known) {
      screens = 'inline'
    } else if (mode === 'narrow') {
      screens = 'sheet'
    } else {
      const inspectorNeeds = inspector === 'inline' ? INSPECTOR_WIDTH.min + RESIZER_WIDTH : 0
      const room = width - PREVIEW_MIN_WIDTH - inspectorNeeds - RESIZER_WIDTH
      screens = room >= SCREENS_WIDTH.min ? 'inline' : 'sheet'
    }
  }

  // Effective inline widths: shrink proportionally (never below each pane's minimum) so that the
  // preview keeps its minimum; unknown width keeps the preferred widths.
  let screensWidth = preferredScreens
  let inspectorWidth = preferredInspector
  let screensMax: number = SCREENS_WIDTH.max
  let inspectorMax: number = INSPECTOR_WIDTH.max
  if (known) {
    const separators = (screens === 'inline' ? RESIZER_WIDTH : 0) + (inspector === 'inline' ? RESIZER_WIDTH : 0)
    const avail = width - PREVIEW_MIN_WIDTH - separators
    if (screens === 'inline' && inspector === 'inline') {
      const over = screensWidth + inspectorWidth - avail
      if (over > 0) {
        const slackS = screensWidth - SCREENS_WIDTH.min
        const slackI = inspectorWidth - INSPECTOR_WIDTH.min
        const slack = slackS + slackI
        if (slack > 0) {
          const cutS = Math.min(slackS, Math.round((over * slackS) / slack))
          const cutI = Math.min(slackI, over - cutS)
          screensWidth -= cutS
          inspectorWidth -= cutI
        }
      }
      screensMax = clamp(avail - inspectorWidth, SCREENS_WIDTH.min, SCREENS_WIDTH.max)
      inspectorMax = clamp(avail - screensWidth, INSPECTOR_WIDTH.min, INSPECTOR_WIDTH.max)
    } else if (screens === 'inline') {
      screensWidth = Math.min(screensWidth, Math.max(SCREENS_WIDTH.min, avail))
      screensMax = clamp(avail, SCREENS_WIDTH.min, SCREENS_WIDTH.max)
    } else if (inspector === 'inline') {
      inspectorWidth = Math.min(inspectorWidth, Math.max(INSPECTOR_WIDTH.min, avail))
      inspectorMax = clamp(avail, INSPECTOR_WIDTH.min, INSPECTOR_WIDTH.max)
    }
  }
  if (screens === 'sheet') screensWidth = sheetWidth(preferredScreens, SCREENS_WIDTH, width)
  if (inspector === 'sheet') inspectorWidth = sheetWidth(preferredInspector, INSPECTOR_WIDTH, width)

  return {
    mode,
    screens,
    inspector,
    screensWidth,
    inspectorWidth,
    screensMax,
    inspectorMax,
    screensOpen,
    inspectorOpen,
    showScreenPicker: mode !== 'wide',
  }
}

/** Width the preview actually gets for a resolved layout (inline panes only). */
export function previewWidthFor(width: number, layout: WorkbenchLayout): number {
  let used = 0
  if (layout.screens === 'inline') used += layout.screensWidth + RESIZER_WIDTH
  if (layout.inspector === 'inline') used += layout.inspectorWidth + RESIZER_WIDTH
  return Math.max(0, width - used)
}
