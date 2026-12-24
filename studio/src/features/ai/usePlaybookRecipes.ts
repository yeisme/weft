import { useQuery, type QueryClient } from '@tanstack/react-query'
import { listPromptRecipes, playbookQueryKeys } from '../../api/endpoints/playbook'

export function usePlaybookPromptRecipes(enabled: boolean, locale: string, q: string, client: QueryClient) {
  return useQuery(
    {
      enabled,
      queryKey: playbookQueryKeys.prompts('', '', q, locale),
      queryFn: ({ signal }) => listPromptRecipes({ locale, q }, signal),
      select: (res) => [...res.items].sort((a, b) => b.use_count - a.use_count),
    },
    client,
  )
}
