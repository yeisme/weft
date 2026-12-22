import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentProviderDTO, AgentProviderKind } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { AgentModelField, ModelSelect, ProviderModelField } from './ModelSelect'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  setStudioLocale('en')
})

function stubFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { method: string; url: string; body?: Record<string, unknown> }[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ method: init?.method ?? 'GET', url: String(url), body: init?.body ? JSON.parse(String(init.body)) : undefined })
    return handler(String(url), init)
  }))
  return calls
}

function Form({ kind, initialKey = '', saved, onModel }: {
  kind: AgentProviderKind; initialKey?: string; saved?: AgentProviderDTO; onModel?: (model: string) => void
}) {
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState(initialKey)
  return <>
    <input aria-label="key" value={apiKey} onChange={(e) => setApiKey(e.target.value)} />
    <ProviderModelField saved={saved} kind={kind} baseUrl="" apiKey={apiKey} model={model}
      onChange={(next) => { setModel(next); onModel?.(next) }} />
    <output data-testid="chosen">{model}</output>
  </>
}

const wrap = (node: React.ReactNode) => {
  setStudioLocale('en')
  return render(<QueryClientProvider client={createStudioQueryClient()}>{node}</QueryClientProvider>)
}

describe('ProviderModelField', () => {
  it('asks for a key first, then fetches with the form values and preselects a preferred model', async () => {
    const calls = stubFetch(() => Response.json({ models: ['claude-sonnet-5-5', 'claude-opus-5-5', 'legacy-3'] }))
    wrap(<Form kind="anthropic" />)
    const fetchButton = screen.getByRole('button', { name: /Fetch models/ })
    expect(fetchButton).toBeDisabled()
    expect(screen.getByText('Enter an API key, then fetch the model list.')).toBeVisible()

    fireEvent.change(screen.getByLabelText('key'), { target: { value: 'k-test' } })
    expect(fetchButton).toBeEnabled()
    fireEvent.click(fetchButton)
    await waitFor(() => expect(screen.getByTestId('chosen')).toHaveTextContent('claude-opus-5-5'))
    expect(calls).toEqual([{ method: 'POST', url: '/api/v1/agent/providers:models', body: { kind: 'anthropic', api_key: 'k-test' } }])
  })

  it('forgets a fetched list as soon as the key or endpoint changes', async () => {
    stubFetch(() => Response.json({ models: ['only-live'] }))
    wrap(<Form kind="openai" initialKey="first" />)
    fireEvent.click(screen.getByRole('button', { name: /Fetch models/ }))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Model' }))
    expect(await screen.findByRole('option', { name: 'only-live' })).toBeVisible()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.change(screen.getByLabelText('key'), { target: { value: 'second' } })
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
    await waitFor(() => expect(screen.queryByRole('option', { name: 'only-live' })).toBeNull())
  })

  it('lists a saved provider’s live catalogue without a key and without typing', async () => {
    const calls = stubFetch(() => Response.json({ models: ['live-1', 'live-2'] }))
    const saved = {
      id: 'p1', name: 'Main', kind: 'openai', default_model: 'live-1', is_default: true, has_api_key: true, created_at: '', updated_at: '',
    } satisfies AgentProviderDTO
    wrap(<Form kind="openai" saved={saved} />)
    await waitFor(() => expect(calls).toContainEqual(expect.objectContaining({ method: 'GET', url: '/api/v1/agent/providers/p1/models' })))
    expect(screen.queryByRole('textbox', { name: 'Model ID' })).toBeNull()
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
    fireEvent.click(await screen.findByRole('option', { name: 'live-2' }))
    expect(screen.getByTestId('chosen')).toHaveTextContent('live-2')
  })

  it('keeps a "Custom…" escape hatch that reveals a text input', async () => {
    stubFetch(() => Response.json({ models: ['a'] }))
    wrap(<Form kind="openai_compatible" />)
    fireEvent.click(screen.getByRole('button', { name: /Fetch models/ }))
    fireEvent.click(await screen.findByRole('combobox', { name: 'Model' }))
    fireEvent.click(await screen.findByRole('option', { name: 'Custom…' }))
    fireEvent.change(await screen.findByPlaceholderText('Model ID'), { target: { value: 'my-local-model' } })
    expect(screen.getByTestId('chosen')).toHaveTextContent('my-local-model')
  })
})

describe('ModelSelect', () => {
  it('falls back to a plain input when nothing is known about the models', () => {
    setStudioLocale('en')
    const onChange = vi.fn()
    render(<ModelSelect value="" onChange={onChange} models={[]} />)
    fireEvent.change(screen.getByPlaceholderText('Model ID'), { target: { value: 'x' } })
    expect(onChange).toHaveBeenCalledWith('x')
  })

  it('offers "Agent default" and Claude Code aliases for a CLI agent without asking the daemon', async () => {
    const calls = stubFetch(() => Response.json({}))
    wrap(<AgentModelField agent={{ id: 'cc', kind: 'headless_cli', command: '/usr/local/bin/claude' }} model="" onChange={() => undefined} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Model' }))
    const list = await screen.findByRole('listbox')
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['Agent default', 'opus', 'sonnet', 'haiku', 'Custom…'])
    expect(calls).toHaveLength(0)
  })
})
