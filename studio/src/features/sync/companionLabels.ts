import type { RegionCompanionKey } from '../../i18n/regionCompanionCopy'

type Say = (key: RegionCompanionKey) => string

const KINDS: Record<string, RegionCompanionKey> = { clipper: 'companion.kind.clipper', raycast: 'companion.kind.raycast', shortcuts: 'companion.kind.shortcuts' }
const SCOPES: Record<string, RegionCompanionKey> = { read: 'companion.scope.read', capture: 'companion.scope.capture', tag: 'companion.scope.tag', full: 'companion.scope.full' }

export const formatCompanionKindLabel = (rc: Say, kind?: string) => rc(KINDS[(kind ?? '').toLowerCase()] ?? 'companion.kind.custom')

export function formatCompanionScopeLabel(rc: Say, scope: string): string {
  const key = SCOPES[scope.toLowerCase()]
  return key ? rc(key) : scope
}
