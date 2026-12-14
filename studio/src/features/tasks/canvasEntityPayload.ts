import type { CanvasNodeDTO, CanvasNodeKind } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { host } from '../../host'
import { useUIStore } from '../../state/ui'

export const CANVAS_ENTITY_MIME = 'application/x-weft-entity'
export const CANVAS_ENTITY_STAGED_EVENT = 'weft:canvas-entity-staged'

export interface CanvasEntityPayload {
  kind: CanvasNodeKind
  id: string
  title: string
  sectionMarkdown: string
}

export function buildCanvasEntityPayload(
  node: CanvasNodeDTO,
  linkedTask?: TaskDTO,
  linkedAsset?: AssetDTO,
  linkedTopic?: TopicDTO,
  linkedDigest?: ResearchDigestDTO,
): CanvasEntityPayload {
  const title =
    (linkedTask?.title ||
      linkedAsset?.title ||
      linkedTopic?.name ||
      linkedDigest?.title ||
      node.title ||
      node.kind).trim()
  const body = (
    linkedTask?.description_md ||
    linkedAsset?.summary ||
    linkedAsset?.excerpt ||
    linkedTopic?.description ||
    linkedDigest?.summary_md ||
    node.body_md ||
    ''
  ).trim()

  const id = node.ref_id || node.id
  const sectionMarkdown = body ? `## ${title}\n\n${body}` : `## ${title}`

  return {
    kind: node.kind,
    id,
    title,
    sectionMarkdown,
  }
}

export function writeCanvasEntityDragPayload(
  dataTransfer: DataTransfer,
  payload: CanvasEntityPayload,
): void {
  dataTransfer.setData(CANVAS_ENTITY_MIME, JSON.stringify(payload))
  dataTransfer.setData('text/plain', payload.sectionMarkdown)
  if (payload.kind === 'asset' && payload.id) {
    dataTransfer.setData('application/x-weft-asset-id', payload.id)
  }
  dataTransfer.effectAllowed = 'copy'
}

export function stageCanvasEntityToRightDrawer(
  payload: CanvasEntityPayload,
  toastTitle: string,
): void {
  void host.copyText(payload.sectionMarkdown).catch(() => {})
  const ui = useUIStore.getState()
  if (payload.kind === 'asset' && payload.id) {
    ui.setSelectedAssetId(payload.id)
  }
  ui.setAgentContextPrompt(payload.sectionMarkdown)
  ui.revealAiDrawer('thread')
  ui.pushToast({ tone: 'success', title: toastTitle })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<CanvasEntityPayload>(CANVAS_ENTITY_STAGED_EVENT, { detail: payload }))
  }
}
