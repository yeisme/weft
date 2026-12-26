import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { PermissionMenu } from './PermissionMenu'
import type { AcpAgentDTO } from '../../../api/endpoints/acp'

const agent = (overrides: Partial<AcpAgentDTO> = {}): AcpAgentDTO => ({
  id: 'agent-1', slug: 'writer', name: 'Writer', kind: 'headless_cli', command: 'writer',
  sandbox_mode: 'confirm_all', permission_support: 'enforced', enabled: true, ...overrides,
} as AcpAgentDTO)

beforeEach(() => {
  setStudioLocale('zh-CN')
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ items: [] })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('PermissionMenu', () => {
  it('names each enforced permission level and sends the selected change', async () => {
    const fetch = vi.mocked(globalThis.fetch)
    render(<QueryClientProvider client={new QueryClient()}><PermissionMenu agent={agent()} /></QueryClientProvider>)

    const toggle = screen.getByTestId('agent-trust-mode-toggle')
    expect(toggle).toHaveAccessibleName('权限：先问我')
    fireEvent.click(toggle)
    expect(screen.getByRole('menuitemradio', { name: /放手做/ })).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('agent-permission-workspace_write'))

    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/v1/acp/agents/agent-1', expect.objectContaining({ method: 'PATCH' })))
    expect(JSON.parse(String(fetch.mock.calls.at(-1)?.[1]?.body))).toEqual({ sandbox_mode: 'workspace_write' })
  })

  it('explains when an external agent controls its own permission policy', () => {
    render(<QueryClientProvider client={new QueryClient()}><PermissionMenu agent={agent({ permission_support: 'remote_policy' })} /></QueryClientProvider>)
    fireEvent.click(screen.getByTestId('agent-trust-mode-toggle'))
    expect(screen.getByTestId('agent-permission-menu')).toHaveTextContent('由远程节点的策略决定')
    expect(screen.queryByRole('menuitemradio')).toBeNull()
  })
})
