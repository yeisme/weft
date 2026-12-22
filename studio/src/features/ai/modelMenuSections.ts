import type { AcpAgentDTO } from '../../api/endpoints/acp'
import type { AgentProviderDTO } from '../../api/types.gen'
import type { ModelMenuT } from '../../i18n/modelMenuCopy'
import { supportsModel, type AgentTarget } from './agentTarget'
import { providerHasCredentials, type Catalog } from './useModelCatalog'

export interface MenuRow {
  key: string
  providerId?: string
  /** `undefined` means "the agent's / offline default" (no model override). */
  model?: string
  label: string
  description?: string
  tag?: string
  selected: boolean
  mono: boolean
}

export interface MenuSection {
  key: string
  title?: string
  kind?: string
  tags: string[]
  rows: MenuRow[]
  loading: boolean
  note?: string
  noteTitle?: string
  retry?: () => void
}

interface BuildInput {
  agent: AcpAgentDTO
  providers: readonly AgentProviderDTO[]
  catalogs: readonly Catalog[]
  agentCatalog: Catalog
  target?: AgentTarget
  query: string
  t: ModelMenuT
  kindLabel: (kind: AgentProviderDTO['kind']) => string
}

/** Pure projection of "what is selectable for the browsed agent" — the only logic worth unit-testing. */
export function buildMenuSections({ agent, providers, catalogs, agentCatalog, target, query, t, kindLabel }: BuildInput): MenuSection[] {
  const typed = query.trim()
  const needle = typed.toLowerCase()
  const match = (...parts: (string | undefined)[]) => !needle || parts.some((part) => part?.toLowerCase().includes(needle))
  const picked = target?.agent_id === agent.id ? target : undefined

  if (agent.kind === 'byok') {
    if (!providers.length) {
      return [{
        key: 'local', tags: [], loading: false,
        rows: [{ key: 'local', label: t('localTools'), description: t('localToolsHint'), selected: Boolean(picked), mono: false }],
      }]
    }
    const defaultId = (providers.find((p) => p.is_default) ?? providers[0]).id
    return providers.flatMap((provider, index): MenuSection[] => {
      const catalog = catalogs[index]
      const here = picked && (picked.provider_id || defaultId) === provider.id
      const chosen = here ? picked.model ?? provider.default_model : undefined
      let models = catalog?.models ?? []
      if (chosen && !models.some((m) => m.id === chosen)) models = [{ id: chosen, label: chosen }, ...models]
      const rows: MenuRow[] = models
        .filter((m) => match(m.id, m.label, m.description, provider.name))
        .map((m) => ({
          key: `${provider.id}:${m.id}`, providerId: provider.id, model: m.id, label: m.label,
          description: m.description, tag: m.isDefault ? t('defaultTag') : undefined,
          selected: chosen === m.id, mono: true,
        }))
      if (typed && !models.some((m) => m.id === typed)) {
        rows.push({
          key: `${provider.id}:custom`, providerId: provider.id, model: typed, selected: false, mono: false,
          label: providers.length > 1 ? t('useCustomOn', { id: typed, provider: provider.name }) : t('useCustom', { id: typed }),
        })
      }
      const loading = catalog?.status === 'loading'
      if (needle && !rows.length && !loading) return []
      const fellBack = catalog?.status === 'fallback' && catalog.reason === 'live'
      return [{
        key: provider.id, title: provider.name, kind: kindLabel(provider.kind), rows, loading,
        tags: [provider.is_default ? t('defaultTag') : '', providerHasCredentials(provider) ? '' : t('noKey')].filter(Boolean),
        note: fellBack ? t('liveFallback') : undefined, retry: fellBack ? catalog?.retry : undefined,
      }]
    })
  }

  const canPick = supportsModel(agent.kind, agent.command)
  const chosen = picked?.model
  let models = agentCatalog.models
  if (chosen && !models.some((m) => m.id === chosen)) models = [{ id: chosen, label: chosen }, ...models]
  const rows: MenuRow[] = []
  if (match(t('agentDefault'), t('agentDefaultHint'))) {
    rows.push({ key: 'default', label: t('agentDefault'), description: t('agentDefaultHint'), selected: Boolean(picked) && !chosen, mono: false })
  }
  if (canPick) {
    for (const m of models) {
      if (!match(m.id, m.label, m.description, m.group)) continue
      rows.push({ key: m.id, model: m.id, label: m.label, description: m.description, selected: chosen === m.id, mono: true })
    }
    if (typed && !models.some((m) => m.id === typed)) {
      rows.push({ key: 'custom', model: typed, label: t('useCustom', { id: typed }), selected: false, mono: false })
    }
  }
  const probeFellBack = agentCatalog.status === 'fallback' && agentCatalog.reason === 'probe'
  return [{
    key: agent.id, tags: [], rows, loading: agentCatalog.status === 'loading',
    note: !canPick ? t('selfSelects') : probeFellBack ? t('probeFallback') : undefined,
    noteTitle: probeFellBack ? agentCatalog.message : undefined,
    retry: probeFellBack ? agentCatalog.retry : undefined,
  }]
}
