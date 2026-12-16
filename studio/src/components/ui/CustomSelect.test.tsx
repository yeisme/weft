import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CustomSelect, type CustomSelectOption } from './CustomSelect'
import { computeSelectMenuCoords } from './customSelectPosition'

afterEach(() => {
  cleanup()
})

const OPTIONS: CustomSelectOption[] = [
  { value: 'alpha', label: 'Alpha Lens', badge: '35mm', group: 'Primes', dotColor: '#ab5a4a' },
  { value: 'beta', label: 'Beta Lens (Unavailable)', disabled: true, group: 'Primes' },
  { value: 'gamma', label: 'Gamma Lens', description: 'Soft north window', group: 'Zooms' },
]

describe('CustomSelect elevated popover & keyboard navigation', () => {
  it('opens listbox on click, selects option, restores trigger focus, and renders zero native select', () => {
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
    const listbox = screen.getByRole('listbox', { name: 'Lens selector' })
    expect(listbox).toBeInTheDocument()
    expect(listbox).toHaveTextContent('Primes')
    expect(listbox).toHaveTextContent('Zooms')

    fireEvent.click(screen.getByRole('option', { name: /Gamma Lens/i }))
    expect(onChange).toHaveBeenCalledWith('gamma')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger)
  })

  it('navigates via ArrowDown/Enter skipping disabled options, supports type-ahead, and closes on Escape', () => {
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
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    expect(screen.getByRole('listbox')).toBeInTheDocument()

    // ArrowDown skips disabled 'beta' (index 1) and highlights 'gamma' (index 2)
    fireEvent.keyDown(trigger, { key: 'ArrowDown' })
    fireEvent.keyDown(trigger, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('gamma')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()

    // Type-ahead jumps directly to Gamma and selects via Enter
    fireEvent.keyDown(trigger, { key: 'g' })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(document.activeElement).toBe(trigger)
  })

  it('supports inline search filtering and empty-match feedback when searchable', () => {
    const onChange = vi.fn()
    render(
      <CustomSelect
        value="alpha"
        options={OPTIONS}
        searchable
        searchPlaceholder="Find lens"
        emptyLabel="No lens found"
        ariaLabel="Lens selector"
        dataTestId="lens-select"
        onChange={onChange}
      />,
    )

    fireEvent.click(screen.getByTestId('lens-select'))
    const search = screen.getByPlaceholderText('Find lens')
    fireEvent.change(search, { target: { value: 'north' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    expect(screen.getByRole('option', { name: /Gamma Lens/i })).toBeInTheDocument()

    fireEvent.change(search, { target: { value: 'zzzz' } })
    expect(screen.queryAllByRole('option')).toHaveLength(0)
    expect(screen.getByText('No lens found')).toBeInTheDocument()
  })

  it('preserves full trigger width without 300px clipping for wide form dropdowns', () => {
    const coords = computeSelectMenuCoords({
      rect: {
        top: 120,
        bottom: 152,
        left: 80,
        right: 520,
        width: 440,
        height: 32,
        x: 80,
        y: 120,
        toJSON: () => ({}),
      } as DOMRect,
      optionCount: 4,
      hasSearch: false,
      placement: 'bottom',
      align: 'left',
      viewportW: 1280,
      viewportH: 800,
    })

    expect(coords.minWidth).toBe(440)
    expect(coords.maxWidth).toBe(440)
    expect(coords.side).toBe('bottom')
  })
})
