import { useQuery } from '@tanstack/react-query'
import { identityQuery } from '../../api/endpoints/auth'
import { runtimeQuery } from '../../api/endpoints/sync'

/** What is remembered about tasks belongs to one workspace, or to one device where there is none. */
export function useTaskScope(): { scope: string; pending: boolean } {
  const identity = useQuery({ ...identityQuery, retry: false })
  const workspace = identity.data?.workspace?.id
  const runtime = useQuery({ ...runtimeQuery, enabled: !identity.isPending && !workspace, retry: false })
  const id = workspace || identity.data?.device_id || runtime.data?.device_id
  return { scope: id ? `:${location.origin}:${id}` : '', pending: identity.isPending || (!id && runtime.isPending) }
}
