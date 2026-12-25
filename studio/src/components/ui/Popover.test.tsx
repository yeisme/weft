import { fireEvent, render, screen } from '@testing-library/react'
import { useRef, useState } from 'react'
import { describe, expect, it } from 'vitest'
import { Popover } from './Popover'

function Demo({ second = false }: { second?: boolean }) {
  const first = useRef<HTMLButtonElement>(null)
  const other = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState<string | null>(null)
  return (
    <>
      <button ref={first} type="button" onClick={() => setOpen('first')}>First</button>
      {second && <button ref={other} type="button" onClick={() => setOpen('second')}>Second</button>}
      <Popover open={open === 'first'} anchorRef={first} onClose={() => setOpen(null)} name="first" label="First popover" testId="first-popover">
        <button type="button">Inside</button>
        <div data-weft-select-listbox="true">Select option</div>
      </Popover>
      {second && <Popover open={open === 'second'} anchorRef={other} onClose={() => setOpen(null)} name="second" label="Second popover" testId="second-popover">Second</Popover>}
    </>
  )
}

describe('Popover', () => {
  it('opens at its button, closes on Escape, and returns focus to the button', () => {
    render(<Demo />)
    const button = screen.getByRole('button', { name: 'First' })
    fireEvent.click(button)
    expect(screen.getByTestId('first-popover')).toBeInTheDocument()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByTestId('first-popover')).toBeNull()
    expect(button).toHaveFocus()
  })

  it('closes on a press elsewhere but stays open inside and on a select listbox', () => {
    render(<Demo />)
    fireEvent.click(screen.getByRole('button', { name: 'First' }))
    const popover = screen.getByTestId('first-popover')
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Inside' }))
    expect(popover).toBeInTheDocument()
    fireEvent.mouseDown(screen.getByText('Select option'))
    expect(popover).toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByTestId('first-popover')).toBeNull()
  })

  it('opening a second popover closes the first', () => {
    render(<Demo second />)
    fireEvent.click(screen.getByRole('button', { name: 'First' }))
    expect(screen.getByTestId('first-popover')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Second' }))
    expect(screen.queryByTestId('first-popover')).toBeNull()
    expect(screen.getByTestId('second-popover')).toBeInTheDocument()
  })

  it('turns upwards when there is no room below the button', () => {
    render(<Demo />)
    const button = screen.getByRole('button', { name: 'First' })
    button.getBoundingClientRect = () => ({ top: 760, bottom: 780, left: 20, right: 100, width: 80, height: 20, x: 20, y: 760, toJSON: () => ({}) })
    fireEvent.click(button)
    expect(screen.getByTestId('first-popover')).toHaveAttribute('data-side', 'top')
  })
})
