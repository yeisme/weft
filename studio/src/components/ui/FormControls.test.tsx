import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { Badge } from './Badge'
import { Checkbox } from './Checkbox'
import { Disclosure } from './Disclosure'
import { Field, Input, PasswordInput, Textarea } from './Input'
import { Switch } from './Switch'

afterEach(() => {
  cleanup()
})

describe('Atelier Form Primitives', () => {
  it('renders Input, PasswordInput toggle, Textarea, and Field accessibility associations', () => {
    setStudioLocale('en')
    render(
      <form>
        <Field label="API Key" htmlFor="api-key" hint="Stored locally">
          <PasswordInput id="api-key" name="api_key" defaultValue="sk-test" />
        </Field>
        <Field label="Notes" htmlFor="notes" error="Required field">
          <Textarea id="notes" invalid />
        </Field>
        <Input size="sm" leadingIcon={<span>#</span>} placeholder="Tag" />
      </form>,
    )

    const pwd = screen.getByLabelText('API Key')
    expect(pwd).toHaveAttribute('type', 'password')
    const revealBtn = screen.getByRole('button', { name: 'Show secret' })
    fireEvent.click(revealBtn)
    expect(pwd).toHaveAttribute('type', 'text')
    expect(screen.getByRole('button', { name: 'Hide secret' })).toHaveAttribute('aria-pressed', 'true')

    const notes = screen.getByLabelText('Notes')
    expect(notes).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('alert')).toHaveTextContent('Required field')
    expect(screen.getByPlaceholderText('Tag')).toBeInTheDocument()
  })

  it('supports controlled and uncontrolled FormData submission for Switch and Checkbox', () => {
    const onSwitch = vi.fn()
    const onCheck = vi.fn()
    let submitted: { enabled: boolean; autoTag: boolean } | null = null

    render(
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const fd = new FormData(e.currentTarget)
          submitted = { enabled: fd.has('enabled'), autoTag: fd.has('auto_tag') }
        }}
      >
        <Switch name="enabled" defaultChecked={false} label="Enable sync" onCheckedChange={onSwitch} />
        <Switch layout="row" checked label="Row toggle" description="Card row style" onCheckedChange={() => {}} />
        <Checkbox name="auto_tag" defaultChecked={false} label="Auto tag" onCheckedChange={onCheck} />
        <button type="submit">Submit</button>
      </form>,
    )

    const sw = screen.getByRole('switch', { name: 'Enable sync' })
    fireEvent.click(sw)
    expect(onSwitch).toHaveBeenCalledWith(true)

    const cb = screen.getByRole('checkbox', { name: 'Auto tag' })
    fireEvent.click(cb)
    expect(onCheck).toHaveBeenCalledWith(true)

    fireEvent.click(screen.getByRole('button', { name: 'Submit' }))
    expect(submitted).toEqual({ enabled: true, autoTag: true })
  })

  it('toggles Disclosure smoothly and renders Badge status dot', () => {
    render(
      <div>
        <Badge tone="ok" dot>
          Enabled
        </Badge>
        <Disclosure variant="card" label="Advanced Security">
          <div>Secret config</div>
        </Disclosure>
      </div>,
    )

    expect(screen.getByText('Enabled')).toBeInTheDocument()
    const summary = screen.getByText('Advanced Security')
    const details = summary.closest('details')!
    expect(details).not.toHaveAttribute('open')
    fireEvent.click(summary)
    expect(details).toHaveAttribute('open')
  })
})
