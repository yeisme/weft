import type { CustomSelectOption, CustomSelectPlacement } from './CustomSelect'

export interface MenuCoords {
  top?: number
  bottom?: number
  left: number
  minWidth: number
  maxWidth: number
  maxHeight: number
  side: 'top' | 'bottom'
}

export function computeSelectMenuCoords(params: {
  rect: DOMRect
  optionCount: number
  hasSearch: boolean
  placement: CustomSelectPlacement
  align: 'left' | 'right'
  viewportW: number
  viewportH: number
}): MenuCoords {
  const { rect, optionCount, hasSearch, placement, align, viewportW, viewportH } = params
  const margin = 8
  const gap = 6
  const searchHeight = hasSearch ? 44 : 0
  const estHeight = Math.min(288, Math.max(optionCount, 1) * 34 + searchHeight + 16)
  const spaceBelow = viewportH - rect.bottom - margin - gap
  const spaceAbove = rect.top - margin - gap
  const openTop =
    placement === 'top'
      ? spaceAbove >= estHeight || spaceAbove >= spaceBelow
      : spaceBelow < estHeight && spaceAbove > spaceBelow

  const availW = Math.max(168, viewportW - margin * 2)
  const triggerW = rect.width > 0 ? rect.width : 168
  const minWidth = Math.min(Math.max(triggerW, 168), availW)
  const maxWidth = Math.min(Math.max(triggerW, 320), availW)
  const rawLeft = align === 'right' ? rect.right - minWidth : rect.left
  const left = Math.max(margin, Math.min(rawLeft, viewportW - minWidth - margin))

  if (openTop) {
    return {
      bottom: Math.max(margin, viewportH - rect.top + gap),
      left,
      minWidth,
      maxWidth,
      maxHeight: Math.max(120, Math.min(264, spaceAbove - searchHeight)),
      side: 'top',
    }
  }

  return {
    top: Math.max(margin, rect.bottom + gap),
    left,
    minWidth,
    maxWidth,
    maxHeight: Math.max(120, Math.min(264, spaceBelow - searchHeight)),
    side: 'bottom',
  }
}

export function filterSelectOptions(
  options: readonly CustomSelectOption[],
  rawQuery: string,
): CustomSelectOption[] {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return [...options]
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      (opt.description && opt.description.toLowerCase().includes(q)) ||
      (opt.badge && opt.badge.toLowerCase().includes(q)) ||
      (opt.group && opt.group.toLowerCase().includes(q)),
  )
}

export function findTypeAheadIndex(
  options: readonly CustomSelectOption[],
  prefix: string,
  startAfter: number,
): number {
  const q = prefix.trim().toLowerCase()
  if (!q || options.length === 0) return -1
  const total = options.length
  for (let offset = 1; offset <= total; offset += 1) {
    const idx = (startAfter + offset + total) % total
    const opt = options[idx]
    if (!opt || opt.disabled) continue
    if (opt.label.toLowerCase().startsWith(q)) return idx
  }
  for (let offset = 1; offset <= total; offset += 1) {
    const idx = (startAfter + offset + total) % total
    const opt = options[idx]
    if (!opt || opt.disabled) continue
    if (opt.label.toLowerCase().includes(q)) return idx
  }
  return -1
}
