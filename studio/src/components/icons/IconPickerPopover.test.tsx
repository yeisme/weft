import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { ACCENT_PALETTES, CREATIVE_ICON_ENTRIES } from './CreativeIcon'
import { IconPickerPopover } from './IconPickerPopover'

beforeEach(() => {
  setStudioLocale('zh-CN')
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('IconPickerPopover curated 36 creative icons & 8 accent palettes', () => {
  it('exposes exactly 36 icons and 8 darkroom palettes and emits updated selections', () => {
    expect(CREATIVE_ICON_ENTRIES.length).toBe(36)
    expect(ACCENT_PALETTES.length).toBe(8)

    const onChange = vi.fn()
    render(<IconPickerPopover icon="clapperboard" accent="amber" onChange={onChange} />)

    fireEvent.click(screen.getByTestId('icon-picker-trigger'))
    const dialog = screen.getByTestId('icon-picker-popover')
    expect(dialog).toBeInTheDocument()

    // Pick accent palette
    fireEvent.click(screen.getByTestId('accent-swatch-violet'))
    expect(onChange).toHaveBeenCalledWith({ icon: 'clapperboard', accent: 'violet' })
    expect(screen.getByTestId('icon-picker-popover')).toBeInTheDocument()

    // Pick creative icon -> emits and closes popover
    fireEvent.click(screen.getByTestId('icon-option-aperture'))
    expect(onChange).toHaveBeenCalledWith({ icon: 'aperture', accent: 'amber' })
    expect(screen.queryByTestId('icon-picker-popover')).not.toBeInTheDocument()
  })
})
