import { useEffect, useRef, useState, type DragEvent, type RefObject } from 'react'
import type { QueryClient } from '@tanstack/react-query'
import { getAsset, ingestAsset, resolveAssetMediaUrl } from '../../api/endpoints/vault'
import type { AssetDTO, ListAssetsResponse, MediaKind } from '../../api/types.gen'
import type { TranslatorFn } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import type { ToastTone } from '../../state/ui'
import {
  ASSET_ID_MIME,
  ASSET_IDS_MIME,
  decodeAssetIdsPayload,
} from '../vault/dragPayload'
import { mergeEntities, type AttachedEntity } from './agentEntities'
import { AGENT_MENTION_QUERY_KEY, type AgentMentionKind } from './agentMentionData'

export const WEFT_ENTITY_MIME = 'application/x-weft-entity'

const MENTION_KINDS = new Set<AgentMentionKind>([
  'asset',
  'task',
  'topic',
  'module',
  'project',
  'tag',
])

export interface DroppedEntityPayload {
  kind: AgentMentionKind | 'section' | string
  id?: string
  title?: string
  subtitle?: string
  sectionMarkdown?: string
  thumbUrl?: string
  mediaKind?: MediaKind
  sourceType?: string
}

export interface UseComposerDropZoneOptions {
  enabled: boolean
  qc: QueryClient
  textareaRef: RefObject<HTMLTextAreaElement | null>
  value: string
  onChangeValue: (nextValue: string) => void
  entities: AttachedEntity[]
  onChangeEntities: (nextEntities: AttachedEntity[]) => void
  onExpandCollapsed?: () => void
  pushToast: (toast: { tone: ToastTone; title: string; description?: string }) => void
  t: TranslatorFn
}

export type ComposerDropKind = 'mention' | 'file' | null

export interface ComposerDropZoneResult {
  isDragOver: boolean
  dropKind: ComposerDropKind
  isUploading: boolean
  dropHandlers: {
    onDragEnter: (e: DragEvent<HTMLElement>) => void
    onDragOver: (e: DragEvent<HTMLElement>) => void
    onDragLeave: (e: DragEvent<HTMLElement>) => void
    onDrop: (e: DragEvent<HTMLElement>) => void
  }
}

function isMentionKind(kind: string): kind is AgentMentionKind {
  return MENTION_KINDS.has(kind as AgentMentionKind)
}

function extractVaultAssetIds(dt: DataTransfer): string[] {
  const multi = decodeAssetIdsPayload(dt.getData(ASSET_IDS_MIME))
  if (multi && multi.length > 0) return multi
  const single = dt.getData(ASSET_ID_MIME)?.trim()
  return single ? [single] : []
}

export function detectDropKind(dt: DataTransfer | null | undefined): ComposerDropKind {
  if (!dt) return null
  const types = dt.types ? Array.from(dt.types) : []
  if (
    types.includes(ASSET_ID_MIME) ||
    types.includes(ASSET_IDS_MIME) ||
    types.includes(WEFT_ENTITY_MIME)
  ) {
    return 'mention'
  }
  if (types.includes('Files') || (dt.files?.length ?? 0) > 0) {
    return 'file'
  }
  if (types.includes('text/plain') || (types.length === 0 && typeof dt.getData === 'function')) {
    return 'mention'
  }
  return null
}

function appendInlineMentions(
  current: string,
  added: AttachedEntity[],
  textarea: HTMLTextAreaElement | null,
): { value: string; caret: number; changed: boolean } {
  const seen = new Set<string>()
  const tokens: string[] = []
  for (const entity of added) {
    const title = entity.title.trim()
    if (!title || seen.has(title)) continue
    seen.add(title)
    const tok = `@${title}`
    if (!current.includes(tok)) tokens.push(tok)
  }
  if (tokens.length === 0) {
    return { value: current, caret: current.length, changed: false }
  }
  const chunk = `${tokens.join(' ')} `
  const isFocused = typeof document !== 'undefined' && textarea !== null && document.activeElement === textarea
  if (isFocused) {
    const start = textarea.selectionStart ?? current.length
    const end = textarea.selectionEnd ?? start
    const prefix = start > 0 && !/\s/.test(current[start - 1]) ? ' ' : ''
    const nextValue = current.slice(0, start) + prefix + chunk + current.slice(end)
    return { value: nextValue, caret: start + prefix.length + chunk.length, changed: true }
  }
  if (!current) {
    return { value: chunk, caret: chunk.length, changed: true }
  }
  const sep = /\s$/.test(current) ? '' : ' '
  const nextValue = `${current}${sep}${chunk}`
  return { value: nextValue, caret: nextValue.length, changed: true }
}

function assetToEntity(asset: AssetDTO): AttachedEntity {
  const mediaKind = asset.blob?.media_kind
  const thumbUrl =
    asset.thumb_url ||
    (mediaKind === 'image' || mediaKind === 'video'
      ? resolveAssetMediaUrl(asset.id, 'thumb256')
      : undefined)
  return {
    kind: 'asset',
    id: asset.id,
    title: asset.title?.trim() || asset.id,
    subtitle: asset.summary?.trim() || asset.note?.trim() || undefined,
    mediaKind,
    sourceType: asset.source_type,
    thumbUrl,
  }
}

function findCachedAsset(qc: QueryClient, id: string): AssetDTO | undefined {
  const direct = qc.getQueryData<AssetDTO>(queryKeys.vaultAsset(id))
  if (direct && direct.id === id) return direct
  return qc
    .getQueriesData<ListAssetsResponse>({ queryKey: queryKeys.vaultAssetsAll })
    .flatMap(([, data]) => data?.items ?? [])
    .find((item) => item.id === id)
}

function formatBlockquote(raw: string): string {
  return raw
    .trim()
    .split(/\r?\n/)
    .map((line) => `> ${line.trimEnd()}`)
    .join('\n')
}

function appendQuotedText(current: string, quote: string): string {
  const cleanQuote = quote.trim()
  if (!cleanQuote) return current
  if (!current.trim()) return cleanQuote
  return `${current.replace(/\n+$/, '')}\n${cleanQuote}`
}

function parseEntityPayloads(raw: string): DroppedEntityPayload[] {
  if (!raw.trim()) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    const items = Array.isArray(parsed) ? parsed : [parsed]
    return items.filter(
      (item): item is DroppedEntityPayload =>
        Boolean(item) && typeof item === 'object' && typeof (item as DroppedEntityPayload).kind === 'string',
    )
  } catch {
    return []
  }
}

/**
 * Universal drop-zone hook for AI composers supporting vault asset cards/stacks,
 * OS local files (uploaded via vault ingest), structured intra-app entities, and plain text quotes.
 */
export function useComposerDropZone({
  enabled,
  qc,
  textareaRef,
  value,
  onChangeValue,
  entities,
  onChangeEntities,
  onExpandCollapsed,
  pushToast,
  t,
}: UseComposerDropZoneOptions): ComposerDropZoneResult {
  const [isDragOver, setIsDragOver] = useState(false)
  const [dropKind, setDropKind] = useState<ComposerDropKind>(null)
  const [isUploading, setIsUploading] = useState(false)
  const dragDepthRef = useRef(0)
  const valueRef = useRef(value)
  const entitiesRef = useRef(entities)
  const onChangeValueRef = useRef(onChangeValue)
  const onChangeEntitiesRef = useRef(onChangeEntities)
  const onExpandRef = useRef(onExpandCollapsed)
  const pushToastRef = useRef(pushToast)
  const tRef = useRef(t)

  useEffect(() => {
    valueRef.current = value
    entitiesRef.current = entities
    onChangeValueRef.current = onChangeValue
    onChangeEntitiesRef.current = onChangeEntities
    onExpandRef.current = onExpandCollapsed
    pushToastRef.current = pushToast
    tRef.current = t
  }, [entities, onChangeEntities, onChangeValue, onExpandCollapsed, pushToast, t, value])

  const focusTextarea = (caret?: number) => {
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      if (typeof caret === 'number') {
        el.setSelectionRange(caret, caret)
      }
    })
  }

  const handleVaultAssetsDrop = async (ids: string[]) => {
    const uniqueIds = [...new Set(ids)]
    const resolved = await Promise.all(
      uniqueIds.map(async (id): Promise<AttachedEntity> => {
        const cached = findCachedAsset(qc, id)
        if (cached) return assetToEntity(cached)
        try {
          const fetched = await getAsset(id)
          if (fetched && typeof fetched.id === 'string') return assetToEntity(fetched)
        } catch {
          // Fall back to bare ID pill if asset metadata fetch fails.
        }
        return { kind: 'asset', id, title: id }
      }),
    )
    if (resolved.length > 0) {
      const nextEntities = mergeEntities(entitiesRef.current, resolved)
      entitiesRef.current = nextEntities
      onChangeEntitiesRef.current(nextEntities)
      const inline = appendInlineMentions(valueRef.current, resolved, textareaRef.current)
      if (inline.changed) {
        valueRef.current = inline.value
        onChangeValueRef.current(inline.value)
      }
      focusTextarea(inline.caret)
    }
  }

  const handleEntityDrop = (payloads: DroppedEntityPayload[]): boolean => {
    const addedEntities: AttachedEntity[] = []
    const quotes: string[] = []

    for (const item of payloads) {
      if (isMentionKind(item.kind) && item.id) {
        addedEntities.push({
          kind: item.kind,
          id: item.id,
          title: item.title?.trim() || item.id,
          subtitle: item.subtitle?.trim() || undefined,
          thumbUrl: item.thumbUrl,
          mediaKind: item.mediaKind,
          sourceType: item.sourceType,
        })
      }
      if (item.sectionMarkdown?.trim()) {
        const mdQuote = formatBlockquote(item.sectionMarkdown)
        if (item.kind === 'section' && item.title?.trim()) {
          quotes.push(`> **${item.title.trim()}**\n${mdQuote}`)
        } else {
          quotes.push(mdQuote)
        }
      } else if (item.kind === 'section' && (item.subtitle?.trim() || item.title?.trim())) {
        quotes.push(formatBlockquote(item.subtitle?.trim() || item.title!.trim()))
      }
    }

    let nextValue = valueRef.current
    let nextCaret: number | undefined
    let valueChanged = false
    if (addedEntities.length > 0) {
      const nextEntities = mergeEntities(entitiesRef.current, addedEntities)
      entitiesRef.current = nextEntities
      onChangeEntitiesRef.current(nextEntities)
      const inline = appendInlineMentions(nextValue, addedEntities, textareaRef.current)
      if (inline.changed) {
        nextValue = inline.value
        nextCaret = inline.caret
        valueChanged = true
      }
    }
    if (quotes.length > 0) {
      nextValue = appendQuotedText(nextValue, quotes.join('\n\n'))
      nextCaret = nextValue.length
      valueChanged = true
    }
    if (valueChanged) {
      valueRef.current = nextValue
      onChangeValueRef.current(nextValue)
    }
    if (addedEntities.length > 0 || quotes.length > 0) {
      focusTextarea(nextCaret)
      return true
    }
    return false
  }

  const handleFilesDrop = async (files: File[]) => {
    setIsUploading(true)
    const added: AttachedEntity[] = []
    try {
      for (const file of files) {
        const title = file.name ? file.name.replace(/\.[^/.]+$/, '').slice(0, 80) : 'Untitled'
        const res = await ingestAsset({
          file,
          filename: file.name || 'asset.bin',
          title,
          stage: 'spark',
          source_type: 'local',
          source_label: 'upload',
        })
        if (res?.asset) added.push(assetToEntity(res.asset))
      }
      if (added.length > 0) {
        onChangeEntitiesRef.current(mergeEntities(entitiesRef.current, added))
        void qc.invalidateQueries({ queryKey: queryKeys.vaultAssetsAll })
        void qc.invalidateQueries({ queryKey: AGENT_MENTION_QUERY_KEY })
        pushToastRef.current({
          tone: 'success',
          title:
            added.length === 1
              ? tRef.current('library.importedOne', { title: added[0].title })
              : tRef.current('library.importedMany', { count: added.length }),
        })
        focusTextarea()
      }
    } catch {
      pushToastRef.current({ tone: 'error', title: tRef.current('common.actionFailed') })
    } finally {
      setIsUploading(false)
    }
  }

  const onDragEnter = (e: DragEvent<HTMLElement>) => {
    const kind = detectDropKind(e.dataTransfer)
    if (!enabled || !kind) return
    e.preventDefault()
    e.stopPropagation()
    dragDepthRef.current += 1
    setDropKind(kind)
    if (dragDepthRef.current === 1) {
      setIsDragOver(true)
      onExpandRef.current?.()
    }
  }

  const onDragOver = (e: DragEvent<HTMLElement>) => {
    const kind = detectDropKind(e.dataTransfer)
    if (!enabled || !kind) return
    e.preventDefault()
    e.stopPropagation()
    setDropKind((prev) => (prev === kind ? prev : kind))
    try {
      e.dataTransfer.dropEffect = 'copy'
    } catch {
      // Ignore read-only DataTransfer mocks.
    }
  }

  const onDragLeave = (e: DragEvent<HTMLElement>) => {
    if (!enabled) return
    e.stopPropagation()
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) {
      setIsDragOver(false)
      setDropKind(null)
    }
  }

  const onDrop = (e: DragEvent<HTMLElement>) => {
    dragDepthRef.current = 0
    setIsDragOver(false)
    setDropKind(null)
    if (!enabled) return
    const dt = e.dataTransfer
    if (!dt) return
    e.preventDefault()
    e.stopPropagation()

    // 1. Vault Asset cards / stacks
    const droppedAssetIds = extractVaultAssetIds(dt)
    if (droppedAssetIds.length > 0) {
      void handleVaultAssetsDrop(droppedAssetIds)
      return
    }

    // 2. Structured intra-app entities
    const entityPayloads = parseEntityPayloads(dt.getData(WEFT_ENTITY_MIME))
    if (entityPayloads.length > 0 && handleEntityDrop(entityPayloads)) {
      return
    }

    // 3. OS local files
    const files = Array.from(dt.files ?? [])
    if (files.length > 0) {
      void handleFilesDrop(files)
      return
    }

    // 4. Plain selected text
    const plain = dt.getData('text/plain')
    if (plain && plain.trim()) {
      onChangeValueRef.current(appendQuotedText(valueRef.current, formatBlockquote(plain)))
      focusTextarea()
    }
  }

  return {
    isDragOver,
    dropKind,
    isUploading,
    dropHandlers: {
      onDragEnter,
      onDragOver,
      onDragLeave,
      onDrop,
    },
  }
}
