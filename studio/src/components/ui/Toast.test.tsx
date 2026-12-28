import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { ToastViewport } from './Toast'

const say = (title: string, action?: { label: string; run: () => void }) => act(() => { useUIStore.getState().pushToast({ tone: 'info', title, action }) })
const card = (title: string) => screen.getByText(title).closest('.weft-toast')!

beforeEach(() => { setStudioLocale('en'); useUIStore.setState({ toasts: [] }) })
afterEach(() => { useUIStore.setState({ toasts: [] }) })

describe('messages', () => {
  it('shows the newest in front and only the edges of the older ones', () => {
    render(<ToastViewport />)
    say('First')
    expect(card('First')).not.toHaveAttribute('data-behind')
    say('Second')
    expect(card('Second')).not.toHaveAttribute('data-behind')
    expect(card('First')).toHaveAttribute('data-behind')
  })

  it('fans out under the pointer, so an older one can still be undone', () => {
    const undo = vi.fn()
    render(<ToastViewport />)
    say('Moved', { label: 'Undo', run: undo })
    say('Saved')
    fireEvent.mouseEnter(screen.getByTestId('toast-viewport'))
    expect(card('Moved')).not.toHaveAttribute('data-behind')
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(undo).toHaveBeenCalledOnce()
    expect(screen.queryByText('Moved')).toBeNull()
  })
})
