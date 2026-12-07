import { QueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../api/client'
import type { ListAgentRunsParams } from '../api/endpoints/agents'
import type { ListTemplateDemosParams } from '../api/endpoints/demos'
import type { ListEvidenceParams } from '../api/endpoints/evidence'
import type { ListSolutionsParams } from '../api/endpoints/solutions'
import type { ListAssetsParams, ListLinksParams } from '../api/endpoints/vault'

export const queryKeys = {
  health: ['health'] as const,
  authStatus: ['authStatus'] as const,
  mcpStatus: ['mcpStatus'] as const,
  dependencies: ['dependencies'] as const,
  repos: ['repos'] as const,
  repoStatus: (repoId: string) => ['repoStatus', repoId] as const,
  repoFacets: (repoId: string) => ['repoFacets', repoId] as const,
  repoDiff: (repoId: string, path?: string) => ['repoDiff', repoId, path ?? ''] as const,
  repoHistory: (repoId: string, path?: string) => ['repoHistory', repoId, path ?? ''] as const,
  solutions: (repoId: string, params?: ListSolutionsParams) =>
    ['solutions', repoId, params ?? {}] as const,
  solutionsForRepo: (repoId: string) => ['solutions', repoId] as const,
  solution: (repoId: string, pkg: string, id: string) => ['solution', repoId, pkg, id] as const,
  recipesAll: ['recipes'] as const,
  recipes: (repoId: string) => ['recipes', repoId] as const,
  recipe: (repoId: string, recipeId: string) => ['recipe', repoId, recipeId] as const,
  file: (repoId: string, pkg: string, id: string, relPath: string) =>
    ['file', repoId, pkg, id, relPath] as const,
  filesForSolution: (repoId: string, pkg: string, id: string) =>
    ['file', repoId, pkg, id] as const,
  job: (jobId: string) => ['job', jobId] as const,
  vaultAssetsAll: ['vaultAssets'] as const,
  vaultAssets: (params?: ListAssetsParams) => ['vaultAssets', params ?? {}] as const,
  vaultAsset: (assetId: string) => ['vaultAsset', assetId] as const,
  vaultFacets: ['vaultFacets'] as const,
  vaultCollectionsAll: ['vaultCollections'] as const,
  vaultCollections: (kind?: string) => ['vaultCollections', kind ?? 'all'] as const,
  vaultCollection: (collectionId: string) => ['vaultCollection', collectionId] as const,
  vaultLinksAll: ['vaultLinks'] as const,
  vaultLinks: (params?: ListLinksParams) => ['vaultLinks', params ?? {}] as const,
  vaultEvidenceAll: ['vaultEvidence'] as const,
  vaultEvidence: (params?: ListEvidenceParams) => ['vaultEvidence', params ?? {}] as const,
  vaultEvidenceSummary: (repoId?: string) => ['vaultEvidenceSummary', repoId ?? ''] as const,
  dramaProjects: ['dramaProjects'] as const,
  dramaProject: (projectId: string) => ['dramaProject', projectId] as const,
  remoteSources: ['remoteSources'] as const,
  remoteCatalog: (sourceId: string) => ['remoteCatalog', sourceId] as const,
  overviewAnalytics: (repoId?: string) => ['overviewAnalytics', repoId ?? ''] as const,
  templateDemosAll: ['templateDemos'] as const,
  templateDemos: (params?: ListTemplateDemosParams) => ['templateDemos', params ?? {}] as const,
  agentProviders: ['agentProviders'] as const,
  agentProfiles: ['agentProfiles'] as const,
  agentRunsAll: ['agentRuns'] as const,
  agentRuns: (params?: ListAgentRunsParams) => ['agentRuns', params ?? {}] as const,
  agentRun: (runId: string) => ['agentRun', runId] as const,
}

export function createStudioQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 15_000,
        refetchOnWindowFocus: false,
        retry: (failureCount, error) => {
          if (failureCount >= 2) return false
          if (isWeftAPIError(error)) {
            return error.retryable
          }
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
