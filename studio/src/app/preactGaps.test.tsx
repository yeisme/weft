import { act, fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it, vi } from 'vitest'

function Row({ given }: { given?: (el: HTMLInputElement | null) => void }) {
  const [open, setOpen] = useState(false)
  const [words, setWords] = useState('')
  const kept = useRef<HTMLInputElement>(null)
  const [found, setFound] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)}>Rename</button>
      {open && <input autoFocus ref={given ?? kept} aria-label="Name" value={words} onChange={(e) => setWords(e.currentTarget.value)} />}
      <input aria-label="Elsewhere" data-found={found} onFocus={() => setFound(kept.current !== null)} />
    </>
  )
}

describe('autoFocus', () => {
  it('puts the caret into a field that opens in place', () => {
    render(<Row />)
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    expect(screen.getByLabelText('Name')).toHaveFocus()
  })

  it('does not take the caret back when the field is drawn again', () => {
    render(<Row />)
    fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
    act(() => screen.getByLabelText('Elsewhere').focus())
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'New' } })
    expect(screen.getByLabelText('Elsewhere')).toHaveFocus()
    expect(screen.getByLabelText('Elsewhere')).toHaveAttribute('data-found', 'true')
  })

  it('focuses again when the field opens again, and leaves the ref of the component alone', () => {
    const given = vi.fn()
    render(<Row given={given} />)
    const button = screen.getByRole('button', { name: 'Rename' })
    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.click(button)
    expect(screen.getByLabelText('Name')).toHaveFocus()
    expect(given).toHaveBeenCalledWith(screen.getByLabelText('Name'))
    expect(given.mock.calls.map(([el]) => (el ? 'here' : 'gone'))).toEqual(['here', 'gone', 'here'])
  })
})

describe('tabIndex in a drawing', () => {
  it('makes the part a stop for the Tab key', () => {
    render(<svg><g role="button" tabIndex={0} aria-label="Remove the line" /></svg>)
    // In SVG names are case-sensitive: `tabIndex` would mean nothing.
    expect(screen.getByRole('button', { name: 'Remove the line' }).getAttribute('tabindex')).toBe('0')
  })
})
