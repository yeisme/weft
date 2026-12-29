import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { Question } from '../page/Question'
import { Modal } from './Modal'

afterEach(cleanup)

function Page({ asks = false }: { asks?: boolean }) {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>open</button>
      {asks ? open && <Question title="Sure?" body="It is gone then." yes="Yes" onYes={close} onNo={close} />
        : <Modal open={open} onClose={close} title="Sheet"><button type="button">inside</button></Modal>}
    </>
  )
}

describe('the focus and a dialog', () => {
  const press = () => { const button = screen.getByRole('button', { name: 'open' }); button.focus(); fireEvent.click(button); return button }

  it('begins in the sheet itself and not on the button that closes it', () => {
    render(<Page />)
    press()
    expect(screen.getByRole('dialog')).toHaveFocus()
  })

  it('leaves Escape to the input method before it dismisses the sheet', () => {
    render(<Page />)
    const opener = press()
    const dialog = screen.getByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape', isComposing: true })
    expect(dialog).toBeInTheDocument()
    fireEvent.keyDown(dialog, { key: 'Escape', keyCode: 229 })
    expect(dialog).toBeInTheDocument()
    fireEvent.keyDown(dialog, { key: 'Escape' })
    expect(dialog).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })

  it('keeps Tab and a window-level Escape in the most recently opened modal', () => {
    function Stack() {
      const [first, setFirst] = useState(true)
      const [second, setSecond] = useState(false)
      return <>
        <Modal open={first} title="First" onClose={() => setFirst(false)}>
          <button type="button" onClick={() => setSecond(true)}>next</button>
        </Modal>
        <Modal open={second} title="Second" onClose={() => setSecond(false)}>
          <button type="button">last</button>
        </Modal>
      </>
    }
    render(<Stack />)
    const next = screen.getByText('next')
    next.focus()
    fireEvent.click(next)
    const top = screen.getByRole('dialog', { name: 'Second' })
    const last = screen.getByText('last')
    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(top.querySelector('button')).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(top).not.toBeInTheDocument()
    expect(next).toHaveFocus()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('names the close button and shows its shortcut on focus', () => {
    render(<Page />)
    press()
    const close = screen.getByRole('button', { name: /关闭弹窗|Close modal/ })
    fireEvent.focus(close)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Esc')
  })

  it('goes back to what opened it, also when something in it took the focus by itself', () => {
    render(<Page asks />)
    const button = press()
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement)
    fireEvent.click(screen.getByRole('button', { name: /取消|Cancel/ }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(button).toHaveFocus()
  })
})
