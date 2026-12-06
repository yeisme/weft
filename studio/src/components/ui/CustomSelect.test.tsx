import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CustomSelect, type CustomSelectOption } from './CustomSelect'

afterEach(() => {
  cleanup()
})

const OPTIONS: CustomSelectOption[] = [
  { value: 'alpha', label: 'Alpha Lens', badge: '35mm' },
  { value: 'beta', label: 'Beta Lens (Unavailable)', disabled: true },
  { value: 'gamma', label: 'Gamma Lens', description: 'Soft north window' },
]

describe('CustomSelect frosted popover & keyboard navigation', () => {
  it('opens listbox on click, selects option, and never renders a native select element', () => {
    const onChange = vi.fn()
    const { container } = render(
      <CustomSelect
        value=""
        options={OPTIONS}
        placeholder="Choose lens"
        ariaLabel="Lens selector"
        dataTestId="lens-select"
        onChange={onChange}
      />,
    )

    expect(container.querySelectorAll('select').length).toBe(0)
    const trigger = screen.getByTestId('lens-select')
    expect(trigger).toHaveAttribute('role', 'combobox')
    expect(trigger).toHaveTextContent('Choose lens')

    fireEvent.click(trigger)
    expect(screen.getByRole('listbox', { name: 'Lens selector' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('option', { name: /Gamma Lens/i }))
    expect(onChange).toHaveBeenCalledWith('gamma')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('navigates via ArrowDown/Enter skipping disabled options and closes on Escape', () => {
    const onChange = vi.fn()
    render(
      <CustomSelect
        value="alpha"
        options={OPTIONS}
        ariaLabel="Lens selector"
        dataTestId="lens-select"
        onChange={onChange}
      />,
    )

    const trigger = screen.getByTestId('lens-select')
    // Open with ArrowDown (starts at active 'alpha' = index 0)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    // ArrowDown skips disabled 'beta' (index 1) and highlights 'gamma' (index 2)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('gamma')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    // Re-open and dismiss with Escape
    fireEvent.click(trigger)
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })
})
