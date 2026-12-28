import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AcpAgentDTO } from '../../api/endpoints/acp'
import { setStudioLocale } from '../../i18n'
import { AgentManagerPanel } from './AgentManagerPanel'
import { fakeDaemon, mount, resetAgent } from './layer/agentTestKit'

beforeEach(() => resetAgent('zh-CN'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const agent = (over: Partial<AcpAgentDTO> = {}): AcpAgentDTO => ({
  id: 'agt_weft_byok', slug: 'weft-byok', name: 'Weft', kind: 'byok', command: '',
  sandbox_mode: 'read_only', permission_support: 'enforced', max_concurrency: 2, timeout_sec: 120,
  enabled: true, builtin: true, status: 'idle', ...over,
})
const outside = (slug: string, over: Partial<AcpAgentDTO>) => agent({ id: `a_${slug}`, slug, name: slug, command: slug, builtin: false, ...over })

const listing = (agents: AcpAgentDTO[]) => fakeDaemon(({ path }) => (path === '/api/v1/acp/agents' ? { items: agents } : { items: [], engines: [] }))

const card = (slug: string) => screen.findByTestId(`agent-card-${slug}`)
const edit = async (slug: string) => {
  fireEvent.click(within(await card(slug)).getByRole('button', { name: /^编辑/ }))
  return screen.getByRole('dialog')
}
const OWN_FOLDER = '留空时使用 Weft 为它单独准备的文件夹'

describe('Agent settings', () => {
  it('sums up what each Agent may do, its limits and its program, in either language', async () => {
    const rows = [
      { slug: 'ro', sandbox_mode: 'read_only', permission_support: 'enforced', zh: '只读', en: 'Read-only' },
      { slug: 'review', sandbox_mode: 'confirm_all', permission_support: 'on_request', zh: '审阅', en: 'Review' },
      { slug: 'collab', sandbox_mode: 'workspace_write', permission_support: undefined, zh: '协作', en: 'Collab' },
      { slug: 'loose', sandbox_mode: 'read_only', permission_support: 'unsupported', zh: '不受控', en: 'Uncontrolled' },
      { slug: 'far', sandbox_mode: 'read_only', permission_support: 'remote_policy', zh: '远程策略', en: 'Remote policy' },
    ] as const
    listing(rows.map(({ slug, sandbox_mode, permission_support }) => outside(slug, { kind: 'headless_cli', sandbox_mode, permission_support })))
    mount(<AgentManagerPanel />)
    await card('ro')
    const summary = (slug: string) => screen.getByTestId(`agent-summary-${slug}`).textContent
    for (const { slug, zh } of rows) expect(summary(slug)).toBe(`权限：${zh} · 同时最多 2 件事 · 每件最多 120 秒 · ${slug}`)
    act(() => setStudioLocale('en'))
    for (const { slug, en } of rows) expect(summary(slug)).toBe(`Permissions: ${en} · Up to 2 at once · 120 s each · ${slug}`)
  })

  it('says where Weft cannot hold an Agent to the setting, on the card and while editing it', async () => {
    listing([
      agent(),
      outside('peer', { kind: 'acp_stdio', permission_support: 'on_request' }),
      outside('tool', { kind: 'headless_cli', permission_support: 'unsupported' }),
      outside('node', { kind: 'acp_remote', command: '', permission_support: 'remote_policy' }),
    ])
    mount(<AgentManagerPanel />)
    const uncontrolled = 'Weft 控制不了这个命令行工具，它可能直接改动文件'
    const tool = await card('tool')
    expect(tool).toHaveTextContent(uncontrolled)
    expect(screen.getByTestId('agent-card-peer')).toHaveTextContent('改动前由 Agent 询问，Weft 按此设置答复')
    expect(screen.getByTestId('agent-card-node')).toHaveTextContent('由远程节点的策略决定')
    expect(screen.queryByTestId('agent-permission-note-weft-byok')).toBeNull()

    const form = await edit('tool')
    expect(form).toHaveTextContent(uncontrolled)
    expect(within(form).getByRole('combobox', { name: '权限' })).toHaveTextContent('只读')
    // The daemon judged the saved command. A different one is unknown until it is saved.
    const command = within(form).getByPlaceholderText('claude')
    fireEvent.change(command, { target: { value: 'claude' } })
    expect(form).not.toHaveTextContent(uncontrolled)
    fireEvent.change(command, { target: { value: 'tool' } })
    expect(form).toHaveTextContent(uncontrolled)

    act(() => setStudioLocale('en'))
    expect(form).toHaveTextContent('Weft cannot control this command-line tool; it may change files directly')
    expect(tool).toHaveTextContent('Weft cannot control this command-line tool; it may change files directly')
  })

  it('promises a folder of its own only to Agents Weft starts on this machine', async () => {
    listing([
      agent(),
      outside('tool', { kind: 'headless_cli' }),
      outside('peer', { kind: 'acp_stdio' }),
      outside('node', { kind: 'acp_remote', command: '', permission_support: 'remote_policy' }),
    ])
    mount(<AgentManagerPanel />)
    for (const [slug, promised] of [['weft-byok', false], ['tool', true], ['peer', true], ['node', false]] as const) {
      const form = await edit(slug)
      if (promised) expect(form, slug).toHaveTextContent(OWN_FOLDER)
      else expect(form, slug).not.toHaveTextContent(OWN_FOLDER)
      fireEvent.click(within(form).getByRole('button', { name: '取消' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    }
  })
})
