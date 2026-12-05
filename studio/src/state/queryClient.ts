import { QueryClient } from '@tanstack/react-query'
import { isWeftAPIError } from '../api/client'
import type { ListSolutionsParams } from '../api/endpoints/solutions'

export const queryKeys = {
  health: ['health'] as const,
  dependencies: ['dependencies'] as const,
  repos: ['repos'] as const,
  repoStatus: (repoId: string) => ['repoStatus', repoId] as const,
  repoFacets: (repoId: string) => ['repoFacets', repoId] as const,
  solutions: (repoId: string, params?: ListSolutionsParams) =>
    ['solutions', repoId, params ?? {}] as const,
  solutionsForRepo: (repoId: string) => ['solutions', repoId] as const,
  solution: (repoId: string, pkg: string, id: string) => ['solution', repoId, pkg, id] as const,
  file: (repoId: string, pkg: string, id: string, relPath: string) =>
    ['file', repoId, pkg, id, relPath] as const,
  filesForSolution: (repoId: string, pkg: string, id: string) =>
    ['file', repoId, pkg, id] as const,
  job: (jobId: string) => ['job', jobId] as const,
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
