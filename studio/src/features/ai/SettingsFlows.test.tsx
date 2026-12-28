import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../../state/ui'
import { AutomationRulesPanel } from './AutomationRulesPanel'
import { fakeDaemon, mount, resetAgent } from './layer/agentTestKit'
import { RemoteAcpPanel } from './RemoteAcpPanel'
import { SkillsPanel } from './SkillsPanel'

beforeEach(() => resetAgent('zh-CN'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const builtin = { id: 'distill-sparks', slug: 'distill-sparks', name: 'Distill Sparks', description: '', system_prompt: 'p', builtin: true, enabled: true }
const own = { id: 'group', slug: 'group', name: '按颜色分组', description: '', system_prompt: '按主色分组', builtin: false, enabled: true }
const run = {
  id: 'run_1', skill_id: 'group', prompt: '这周的', mode: 'live_llm', status: 'ok', response_markdown: '分成了两组', duration_ms: 1200, applied_count: 0,
  proposals: [{ id: 'p1', kind: 'tag', title: '加标签「暖色」', summary: '四张都偏黄', applied: false }],
}
const change = { id: 'c1', actor: 'skill:group', summary: 'Tagged 4 assets', affected_count: 4, undone: false }
const rule = (over: object) => ({ id: 'r_own', slug: 'own', name: '我的规则', trigger_event: 'vault.asset', filter_query: 'tag:海报', action_kind: 'add_tags', action_config: { tags: ['待整理', '海报'] }, enabled: true, builtin: false, run_count: 2, ...over })

const menuOf = (name: string) => fireEvent.click(screen.getByRole('button', { name: `更多 · ${name}` }))
const choose = (name: string) => fireEvent.click(screen.getByRole('menuitem', { name }))

describe('the skills page', () => {
  const answer = (done: { value: boolean }) => fakeDaemon(({ method, path }) => {
    if (path === '/api/v1/skills') return { items: [builtin, own] }
    if (path === '/api/v1/skills/group:run') { done.value = true; return run }
    if (path.startsWith('/api/v1/agent/runs') && method === 'GET') return { items: done.value ? [run] : [] }
    if (path.startsWith('/api/v1/changes?')) return { items: [change] }
    if (path.endsWith(':apply-proposal')) return { message: '已加标签', change_id: 'chg_1' }
    if (path === '/api/v1/changes:undo') return { restored_count: 4 }
  })

  it('asks what to work on, runs, opens the answer and applies what it suggests', async () => {
    const daemon = answer({ value: false })
    mount(<SkillsPanel />)
    fireEvent.click(await screen.findByTestId('skill-open-group'))
    fireEvent.change(within(screen.getByTestId('skill-run-form')).getByRole('textbox'), { target: { value: '这周的' } })
    fireEvent.click(screen.getByTestId('skill-run-submit'))
    await waitFor(() => expect(screen.getByTestId('skill-run-answer-run_1')).toHaveTextContent('分成了两组'))
    expect(daemon.sent('/skills/group:run')[0].body).toEqual({ prompt: '这周的', locale: 'zh-CN' })
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '确认并应用' }))
    await waitFor(() => expect(daemon.sent(':apply-proposal')[0]?.body).toEqual({ proposal_id: 'p1' }))
  })

  it('says who changed what in words, and takes it back', async () => {
    const daemon = answer({ value: false })
    mount(<SkillsPanel />)
    const line = await screen.findByTestId('change-c1')
    await waitFor(() => expect(line).toHaveTextContent('技能 · 按颜色分组'))
    expect(line).toHaveTextContent('给 4 个素材加标签')
    fireEvent.click(within(line).getByRole('button', { name: '撤销' }))
    await waitFor(() => expect(daemon.sent('/changes:undo')[0]?.body).toEqual({ change_id: 'c1' }))
  })

  it('deletes only a skill of one’s own, and asks first', async () => {
    const daemon = answer({ value: false })
    mount(<SkillsPanel />)
    await screen.findByTestId('skill-group')
    expect(screen.queryByRole('button', { name: '更多 · 整理收集箱' })).toBeNull()
    menuOf('按颜色分组')
    choose('删除')
    expect(daemon.sent('/skills/group', 'DELETE')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('skill-delete-yes'))
    await waitFor(() => expect(daemon.sent('/skills/group', 'DELETE')).toHaveLength(1))
  })

  it('offers nothing to press where nothing can be written', async () => {
    useUIStore.setState({ daemonReadonly: true })
    answer({ value: false })
    mount(<SkillsPanel />)
    await screen.findByTestId('skill-group')
    await screen.findByTestId('change-c1')
    expect(screen.queryByTestId('skill-open-group')).toBeNull()
    expect(screen.queryByTestId('skill-add')).toBeNull()
    expect(screen.queryByRole('button', { name: '撤销' })).toBeNull()
  })
})

describe('the automation page', () => {
  const answer = () => fakeDaemon(({ method, path }) => {
    if (path === '/api/v1/skills') return { items: [builtin, own] }
    if (path === '/api/v1/engine/rules' && method === 'GET') return { items: [rule({}), rule({ id: 'r_file', slug: 'filed', name: '文件里的', source_file: 'rules/a.yaml' })] }
    if (path === '/api/v1/engine/rules/r_own:test') return { rule_id: 'r_own', matched_count: 3 }
  })

  it('reads as a sentence, says what trying it would do, and switches it off', async () => {
    const daemon = answer()
    mount(<AutomationRulesPanel />)
    const line = await screen.findByTestId('rule-card-own')
    expect(line).toHaveTextContent('当 素材入库或更新，满足 tag:海报，就 批量加标签（待整理、海报）')
    fireEvent.click(screen.getByTestId('rule-test-own'))
    expect(await screen.findByTestId('rule-dryrun-result-own')).toHaveTextContent('现在有 3 项符合')
    fireEvent.click(within(line).getByRole('switch'))
    await waitFor(() => expect(daemon.sent('/engine/rules/r_own', 'PATCH')[0]?.body).toEqual({ enabled: false }))
  })

  it('asks before deleting, and says when a file brings the rule back', async () => {
    const daemon = answer()
    mount(<AutomationRulesPanel />)
    await screen.findByTestId('rule-card-own')
    menuOf('文件里的')
    choose('删除')
    expect(screen.getByTestId('rule-delete')).toHaveTextContent('rules/a.yaml')
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    menuOf('我的规则')
    choose('删除')
    expect(screen.getByTestId('rule-delete')).toHaveTextContent('不会再自动做')
    expect(daemon.sent('/engine/rules/r_own', 'DELETE')).toHaveLength(0)
    fireEvent.click(screen.getByTestId('rule-delete-yes'))
    await waitFor(() => expect(daemon.sent('/engine/rules/r_own', 'DELETE')).toHaveLength(1))
  })

  it('has a new rule choose among the skills there are', async () => {
    const daemon = answer()
    mount(<AutomationRulesPanel />)
    await screen.findByTestId('rule-card-own')
    fireEvent.click(screen.getByTestId('add-rule-btn'))
    fireEvent.change(document.querySelector('form input[required]')!, { target: { value: '收进来就分组' } })
    fireEvent.click(screen.getByTestId('rule-target-select'))
    fireEvent.click(screen.getByRole('option', { name: '按颜色分组' }))
    fireEvent.click(screen.getByRole('button', { name: '创建' }))
    await waitFor(() => expect(daemon.sent('/engine/rules')[0]?.body).toMatchObject({ name: '收进来就分组', action_kind: 'run_skill', action_config: { skill_slug: 'group' } }))
  })
})

describe('remote nodes', () => {
  it('are deleted from their menu, after asking', async () => {
    const daemon = fakeDaemon(({ method, path }) => {
      if (path === '/api/v1/acp/remote/nodes' && method === 'GET') return { items: [{ id: 'rn_1', node_id: 'n', name: '旧电脑', transport: 'wss', state: 'revoked', sandbox_tier: 'none', allowed_risk_tier: 'R1', redaction_count: 0 }] }
      if (path === '/api/v1/acp/remote/engines') return { engines: [] }
    })
    mount(<RemoteAcpPanel />)
    await screen.findByTestId('remote-node-card-rn_1')
    menuOf('旧电脑')
    // A node that is revoked already has nothing left to revoke.
    expect(screen.queryByRole('menuitem', { name: '吊销' })).toBeNull()
    choose('删除')
    fireEvent.click(screen.getByTestId('remote-node-delete-yes'))
    await waitFor(() => expect(daemon.sent('/remote/nodes/rn_1', 'DELETE')).toHaveLength(1))
  })
})
