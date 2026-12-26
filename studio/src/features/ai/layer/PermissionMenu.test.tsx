import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const menu = (given: AcpAgentDTO, disabled?: boolean) =>
  render(<QueryClientProvider client={new QueryClient()}><PermissionMenu agent={given} disabled={disabled} /></QueryClientProvider>)
const toggle = () => screen.getByTestId('agent-trust-mode-toggle')
const levels = () => screen.queryAllByRole('menuitemradio')
const writes = () => vi.mocked(globalThis.fetch).mock.calls.filter(([, init]) => init?.method === 'PATCH')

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

  it('says in words what each level means for the Agent it is about', () => {
    const { rerender } = menu(agent({ kind: 'byok', sandbox_mode: 'read_only' }))
    fireEvent.click(toggle())
    expect(levels().map((row) => row.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    expect(levels()[1]).toHaveTextContent('要改什么先列给你看，点了才改')
    expect(levels()[2]).toHaveTextContent('直接改，每一步都能撤销')

    // A program Weft only starts cannot show each change first, and the words do not pretend it can.
    rerender(<QueryClientProvider client={new QueryClient()}><PermissionMenu agent={agent({ sandbox_mode: 'confirm_all' })} /></QueryClientProvider>)
    expect(levels()[1]).toHaveTextContent('只读运行，把想改的写成建议')
    expect(levels()[2]).toHaveTextContent('直接改工作目录里的文件')
  })

  it('writes nothing when the level that is on is pressed again', () => {
    menu(agent({ sandbox_mode: 'read_only' }))
    fireEvent.click(toggle())
    fireEvent.click(screen.getByTestId('agent-permission-read_only'))
    expect(screen.queryByTestId('agent-permission-menu')).toBeNull()
    expect(writes()).toEqual([])
  })

  it.each(['on_request', undefined] as const)('keeps the choice when support is %s', async (permission_support) => {
    menu(agent({ kind: 'acp_stdio', permission_support, sandbox_mode: 'workspace_write' }))
    expect(toggle()).toHaveAccessibleName('权限：放手做')
    fireEvent.click(toggle())
    expect(levels()).toHaveLength(3)
    if (permission_support) expect(screen.getByTestId('agent-permission-menu')).toHaveTextContent('改动前由 Agent 询问，Weft 按此设置答复')
    fireEvent.click(screen.getByTestId('agent-permission-confirm_all'))
    await waitFor(() => expect(writes().map(([url, init]) => [String(url), JSON.parse(String(init?.body))])).toEqual([['/api/v1/acp/agents/agent-1', { sandbox_mode: 'confirm_all' }]]))
    await waitFor(() => expect(screen.queryByTestId('agent-permission-menu')).toBeNull())
    expect(toggle()).toHaveFocus()
  })

  it.each([
    ['unsupported', ['不受控', 'Weft 控制不了这个命令行工具，它可能直接改动文件'], ['Uncontrolled', 'Weft cannot control this command-line tool; it may change files directly']],
    ['remote_policy', ['远程策略', '由远程节点的策略决定'], ['Remote policy', 'Decided by the remote node’s policy']],
  ] as const)('names the case instead of a level that would do nothing (%s)', (permission_support, zh, en) => {
    menu(agent({ permission_support, sandbox_mode: 'workspace_write' }))
    for (const [locale, [name, why], prefix] of [['zh-CN', zh, '权限：'], ['en', en, 'Permission: ']] as const) {
      act(() => setStudioLocale(locale))
      expect(toggle()).toHaveTextContent(name)
      expect(toggle()).toHaveAccessibleName(`${prefix}${name}`)
      fireEvent.click(toggle())
      expect(screen.getByRole('dialog')).toHaveTextContent(why)
      expect(levels()).toEqual([])
      fireEvent.click(toggle())
    }
    expect(writes()).toEqual([])
  })

  it('lets read-only be chosen by name, like the other two', async () => {
    menu(agent({ kind: 'byok', sandbox_mode: 'confirm_all' }))
    fireEvent.click(toggle())
    fireEvent.click(screen.getByRole('menuitemradio', { name: /只看不改/ }))
    await waitFor(() => expect(writes().map(([, init]) => JSON.parse(String(init?.body)))).toEqual([{ sandbox_mode: 'read_only' }]))
  })

  it('shows the level while read-only and lets nobody change it', () => {
    menu(agent(), true)
    fireEvent.click(toggle())
    for (const row of levels()) expect(row).toBeDisabled()
  })
})
