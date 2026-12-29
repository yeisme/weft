import { useContext } from 'react'
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query'
import { getAsset } from '../../api/endpoints/vault'
import { queryKeys } from '../../state/queryClient'
import { UiDocumentContext } from './uiChoiceContext'

/** A text can also be drawn where nothing keeps answers, such as a small preview. Then nothing is asked either. */
const NOBODY = new QueryClient()

export function useAnswers() {
  const answers = useContext(QueryClientContext)
  return { client: answers ?? NOBODY, live: Boolean(answers) }
}

/** Whether this text is a page that was handed to somebody. There is no vault behind it, and nothing of the Studio to go to. */
export const useHandedOut = () => useContext(UiDocumentContext)?.mode === 'readonly'

/** What the vault knows about an asset that a text names. It is asked once for everybody who names it. */
export function useNamedAsset(assetId: string, wanted = true) {
  const { client, live } = useAnswers()
  const handedOut = useHandedOut()
  return useQuery({
    queryKey: queryKeys.vaultAsset(assetId),
    queryFn: ({ signal }) => getAsset(assetId, signal),
    enabled: live && !handedOut && wanted && Boolean(assetId),
    staleTime: 60_000,
    retry: false,
  }, client)
}
