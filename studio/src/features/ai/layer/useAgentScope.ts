import { useContext, useMemo } from 'react'
import { UNSAFE_LocationContext } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useI18n } from '../../../i18n'
import { cachedAssets } from '../../../state/assetLists'
import { useAudioPlayerStore } from '../../../state/audioPlayerStore'
import { useUIStore } from '../../../state/ui'
import { pictureUrl } from '../../vault/media/mediaKind'
import { collectLiveWorkspaceContext, useSelectedAssetPreview } from '../FloatingAgentIslandParts'
import type { AttachedEntity } from '../agentEntities'

export interface AgentScope {
  /** What the Agent sees along with the message, or nothing. */
  label: string
  kind: 'assets' | 'prototype' | 'canvas' | 'project' | 'track' | null
  thumbs: string[]
  assetIds: string[]
  projectId?: string
  off: boolean
  toggle: () => void
  workspace: () => ReturnType<typeof collectLiveWorkspaceContext> | null
}

const share = (sensitivity?: string) => sensitivity === 'normal' || sensitivity === 'personal'

/**
 * What the Agent is looking at: the checked files, the picked one, or the thing the page is about. It is part of the message
 * until somebody takes it out, and comes back when something else is picked.
 */
export function useAgentScope(entities: readonly AttachedEntity[]): AgentScope {
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const router = useContext(UNSAFE_LocationContext)
  const pathname = router?.location?.pathname ?? (typeof window !== 'undefined' ? window.location.pathname : '/library')
  const library = pathname === '/' || pathname === '/library'
  const locked = useUIStore((s) => s.agentLocked)
  const checked = useUIStore((s) => s.selectedAssetIds)
  const picked = useUIStore((s) => (library && !s.agentLocked ? s.selectedAssetId : null))
  const prototype = useUIStore((s) => s.activePrototypeContext)
  const board = useUIStore((s) => s.activeCanvasBoardId)
  const document = useUIStore((s) => s.activeBuildDocument)
  const track = useAudioPlayerStore((s) => s.currentTrack())
  const preview = useSelectedAssetPreview(picked, qc)
  const playing = useSelectedAssetPreview(picked ? null : track?.asset_id ?? null, qc)
  const offFor = useUIStore((s) => s.agentScopeOff)

  const found = useMemo(() => {
    const mentioned = new Set(entities.filter((e) => e.kind === 'asset' && !e.entityType).map((e) => e.id))
    const project = /^\/build\/([^/]+)/.exec(pathname)?.[1]
    if (library && !locked && checked.length > 0) {
      const known = new Map(cachedAssets(qc).map((asset) => [asset.id, asset]))
      const list = checked.flatMap((id) => known.get(id) ?? []).filter((asset) => share(asset.sensitivity) && !mentioned.has(asset.id))
      if (list.length > 0) {
        return {
          kind: 'assets' as const, assetIds: list.map((asset) => asset.id), thumbs: list.flatMap((asset) => pictureUrl(asset) ?? []).slice(0, 3),
          label: list.length === 1 ? list[0].title : zh ? `${list.length} 件素材` : `${list.length} files`,
        }
      }
    }
    if (picked && preview.eligible && !mentioned.has(picked)) return { kind: 'assets' as const, assetIds: [picked], thumbs: preview.thumbUrl ? [preview.thumbUrl] : [], label: preview.title ?? picked }
    if (prototype) return { kind: 'prototype' as const, assetIds: [], thumbs: [], label: `${prototype.prototypeTitle} · ${prototype.screenTitle}` }
    if (board) return { kind: 'canvas' as const, assetIds: [], thumbs: [], label: zh ? '这张画布' : 'This canvas' }
    if (project && !entities.some((e) => e.kind === 'project' && e.id === project)) {
      const id = decodeURIComponent(project)
      return { kind: 'project' as const, assetIds: [], thumbs: [], projectId: id, label: (document?.projectId === id && document.title.trim()) || (zh ? '这份文档' : 'This document') }
    }
    if (track && playing.eligible && !mentioned.has(track.asset_id)) return { kind: 'track' as const, assetIds: [track.asset_id], thumbs: [], label: track.title || (zh ? '正在播放的音乐' : 'Now playing') }
    return { kind: null, assetIds: [], thumbs: [], label: '' }
  }, [board, checked, document, entities, library, locked, pathname, picked, playing.eligible, preview.eligible, preview.thumbUrl, preview.title, prototype, qc, track, zh])

  const key = `${found.kind}:${found.assetIds.join()}:${'projectId' in found ? found.projectId : ''}:${found.label}`
  const off = offFor === key
  return {
    ...found,
    assetIds: off ? [] : found.assetIds,
    projectId: off || !('projectId' in found) ? undefined : found.projectId,
    off,
    toggle: () => useUIStore.setState({ agentScopeOff: off ? null : key }),
    workspace: () => (off ? null : collectLiveWorkspaceContext({ pathname, projectId: 'projectId' in found ? found.projectId : undefined, assetIds: found.assetIds }) ?? null),
  }
}
