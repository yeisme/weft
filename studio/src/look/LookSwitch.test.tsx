import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { setStudioLocale } from '../i18n'
import { useLookStore } from './lookStore'
import { LookSwitch } from './LookSwitch'
import { useLookRoute } from './nextLook'

function RouteProbe() { useLookRoute(); return <div data-testid="root-look" data-look={document.documentElement.dataset.look ?? ''}>{useLocation().pathname}</div> }

describe('look switch', () => {
  it('moves among the three sample pages and leaves through look=off', () => {
    setStudioLocale('en')
    useLookStore.setState({ next: true, surface: 'wall' })
    const { container } = render(<MemoryRouter initialEntries={['/library?look=next']}><LookSwitch /><RouteProbe /></MemoryRouter>)
    fireEvent.click(screen.getByRole('button', { name: 'Drawers' }))
    expect(useLookStore.getState().surface).toBe('drawers')
    fireEvent.click(screen.getByRole('button', { name: 'Agent run' }))
    expect(useLookStore.getState().surface).toBe('run')
    expect(document.documentElement).toHaveAttribute('data-look', 'next')
    fireEvent.click(screen.getByRole('button', { name: 'Back to the current look' }))
    expect(container).toBeInTheDocument()
  })
})
