import { skipToken, useQueries, useQuery } from '@tanstack/react-query'
import {
  acpQueryKeys,
  listAcpAgentModels,
  listProviderModels,
  type AcpAgentDTO,
} from '../../api/endpoints/acp'
import { listProviders } from '../../api/endpoints/ai'
import type { AgentProviderDTO } from '../../api/types.gen'
import { queryKeys } from '../../state/queryClient'
import { cliModelPresets, providerModelPresets } from './agentModelPresets'

/** Live catalogues change rarely; the daemon also caches ACP probes for the same window. */
export const MODEL_CATALOG_STALE_MS = 10 * 60_000

export interface CatalogModel {
  id: string
  label: string
  description?: string
  group?: string
  /** Marks the provider's saved default model. */
  isDefault?: boolean
}

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'fallback'

export interface Catalog {
  models: CatalogModel[]
  status: CatalogStatus
  /** Why a fallback list is shown: no saved key, a failed live request, or an agent that reports nothing. */
  reason?: 'no-key' | 'live' | 'probe'
  message?: string
  retry: () => void
}

export function useProviders(enabled = true) {
  return useQuery({
    queryKey: queryKeys.providers,
    queryFn: ({ signal }) => listProviders(signal),
    enabled,
    staleTime: 30_000,
    retry: false,
  })
}

export function providerHasCredentials(provider: AgentProviderDTO): boolean {
  return provider.kind === 'openai_compatible' || provider.has_api_key
}

/** Default provider first, then alphabetical; disabled providers are left out. */
export function usableProviders(items: readonly AgentProviderDTO[] | undefined): AgentProviderDTO[] {
  return (items ?? [])
    .filter((p) => p.enabled !== false)
    .sort((a, b) => Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name))
}

function mergeModels(
  defaultModel: string | undefined,
  lists: readonly (readonly CatalogModel[])[],
): CatalogModel[] {
  const out: CatalogModel[] = []
  const seen = new Set<string>()
  const push = (model: CatalogModel) => {
    const id = model.id.trim()
    if (!id || seen.has(id)) return
    seen.add(id)
    out.push({ ...model, id })
  }
  const fallbackDefault = defaultModel?.trim()
  if (fallbackDefault) push({ id: fallbackDefault, label: fallbackDefault, isDefault: true })
  for (const list of lists) list.forEach(push)
  return out
}

const asModels = (ids: readonly string[]): CatalogModel[] => ids.map((id) => ({ id, label: id }))

/**
 * One live catalogue per saved provider, fetched only while `enabled` (the menu is open).
 * A provider without a saved key never calls out; the saved default model plus presets are shown.
 */
export function useProviderCatalogs(providers: readonly AgentProviderDTO[], enabled: boolean): Catalog[] {
  const results = useQueries({
    queries: providers.map((provider) => ({
      queryKey: acpQueryKeys.providerModels(provider.id),
      queryFn: ({ signal }: { signal: AbortSignal }) => listProviderModels(provider.id, signal),
      enabled: enabled && providerHasCredentials(provider),
      staleTime: MODEL_CATALOG_STALE_MS,
      retry: false,
    })),
  })
  return providers.map((provider, index) => {
    const query = results[index]
    const credentials = providerHasCredentials(provider)
    const liveRaw = query?.data?.models
    const live = Array.isArray(liveRaw) ? liveRaw : []
    const failed = credentials && Boolean(query?.isError || (query?.isSuccess && live.length === 0))
    const fallback = !credentials || failed
    const status: CatalogStatus = !enabled
      ? 'idle'
      : credentials && query?.isFetching && !query.data
        ? 'loading'
        : fallback ? 'fallback' : 'ready'
    return {
      models: mergeModels(provider.default_model, [asModels(fallback ? providerModelPresets(provider.kind) : live)]),
      status,
      reason: !credentials ? 'no-key' : failed ? 'live' : undefined,
      retry: () => void query?.refetch(),
    }
  })
}

export function useProviderCatalog(provider: AgentProviderDTO | undefined, enabled: boolean): Catalog {
  const [catalog] = useProviderCatalogs(provider ? [provider] : [], enabled)
  return catalog ?? { models: [], status: 'idle', retry: () => undefined }
}

/**
 * Models for a non-BYOK agent. ACP stdio agents are asked once (the daemon starts the agent
 * briefly and caches the answer); Claude Code uses its documented aliases; everything else only
 * offers the agent's own default.
 */
export function useAgentCatalog(
  agent: Pick<AcpAgentDTO, 'id' | 'kind' | 'command'> | undefined,
  enabled: boolean,
): Catalog {
  const probe = agent?.kind === 'acp_stdio' && Boolean(agent.id)
  const query = useQuery({
    queryKey: acpQueryKeys.agentModels(agent?.id ?? ''),
    queryFn: probe && enabled && agent ? ({ signal }) => listAcpAgentModels(agent.id, signal) : skipToken,
    staleTime: MODEL_CATALOG_STALE_MS,
    retry: false,
  })
  const retry = () => void query.refetch()
  if (!agent) return { models: [], status: 'idle', retry }
  if (agent.kind === 'headless_cli') {
    return { models: asModels(cliModelPresets(agent.command)), status: enabled ? 'ready' : 'idle', retry }
  }
  if (!probe) return { models: [], status: enabled ? 'ready' : 'idle', retry }
  const reported = (query.data?.models ?? []).map<CatalogModel>((m) => ({
    id: m.id,
    label: m.name?.trim() || m.id,
    description: m.description,
    group: m.group,
  }))
  const unavailable = query.isError || query.data?.source === 'unavailable' || (query.isSuccess && reported.length === 0)
  return {
    models: mergeModels(undefined, [reported]),
    status: !enabled ? 'idle' : query.isFetching && !query.data ? 'loading' : unavailable ? 'fallback' : 'ready',
    reason: unavailable ? 'probe' : undefined,
    message: query.data?.message,
    retry,
  }
}
