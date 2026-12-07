import { QueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../api/client'
import type { ListAssetsParams } from '../api/endpoints/vault'

export const queryKeys = {
  health: ['health'] as const,
  authStatus: ['authStatus'] as const,
  mcpStatus: ['mcpStatus'] as const,
  vaultAssetsAll: ['vaultAssets'] as const,
  vaultAssets: (params?: ListAssetsParams) => ['vaultAssets', params ?? {}] as const,
  vaultAsset: (assetId: string) => ['vaultAsset', assetId] as const,
  vaultFacets: ['vaultFacets'] as const,
  vaultCollectionsAll: ['vaultCollections'] as const,
  vaultCollections: (kind?: string) => ['vaultCollections', kind ?? 'all'] as const,
  tags: ['tags'] as const,
  projectsAll: ['projects'] as const,
  projects: (stage?: string) => ['projects', stage ?? 'all'] as const,
  project: (id: string) => ['project', id] as const,
  projectPackAudit: (id: string) => ['projects', id, 'pack-audit'] as const,
  changes: ['changes'] as const,
  insights: ['insights'] as const,
  providers: ['providers'] as const,
  skills: ['skills'] as const,
  skillRunsAll: ['skillRuns'] as const,
  skillRuns: (skillId?: string) => ['skillRuns', skillId ?? 'all'] as const,
}

export function createStudioQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (failureCount >= 2) return false
          if (isWeftAPIError(error)) return error.retryable
          return false
        },
      },
      mutations: {
        retry: false,
      },
    },
  })
}

export const queryClient = createStudioQueryClient()
