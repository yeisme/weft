import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import type { AttachedEntity } from '../ai/agentEntities'

export function CanvasNodeDetail({ node, onClose }: { node: CanvasNodeDTO; onClose: () => void }) {
  const host = useInspectorHost()
  const { locale } = useI18n()
  if (!host) return null
  const zh = locale === 'zh-CN'
  const title = node.title || (zh ? '画布节点' : 'Canvas node')
  const entity: AttachedEntity | undefined = node.ref_id && (node.kind === 'topic' || node.kind === 'asset')
    ? { kind: node.kind, id: node.ref_id, title }
    : node.ref_id && node.kind === 'prototype'
      ? { kind: 'project', entityType: 'prototype', id: node.ref_id, title }
      : undefined
  return (
    <InspectorContent title={title} entity={entity}>
      <section data-testid="canvas-node-detail" className="h-full space-y-3 overflow-y-auto break-words p-4 text-sm">
        <header className="flex items-start justify-between gap-2">
          <h2 className="min-w-0 font-semibold">{title}</h2>
          <Button size="xs" onClick={onClose}>{zh ? '关闭' : 'Close'}</Button>
        </header>
        <p className="text-xs text-[var(--ink-2)]">{node.kind} · {Math.round(node.w)} × {Math.round(node.h)}</p>
        {node.body_md && <p className="whitespace-pre-wrap">{node.body_md}</p>}
      </section>
    </InspectorContent>
  )
}
