import {ReviewHistory} from '../ai/ReviewHistory'
import { lazy, Suspense, useContext, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { UNSAFE_NavigationContext } from 'react-router-dom'
import type { CanvasNodeDTO } from '../../api/endpoints/canvas'
import type { ResearchDigestDTO } from '../../api/endpoints/research'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { AssetDTO } from '../../api/types.gen'
import { InspectorContent, useInspectorHost } from '../../app/InspectorSelection'
import { buildLibraryUrl } from '../../app/router'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { Skeleton } from '../../components/ui/Skeleton'
import { getSwatchLabel } from '../../design/swatches'
import { useI18n } from '../../i18n'
import { useM13SpatialT } from '../../i18n/m13SpatialCopy'
import type { AttachedEntity } from '../ai/agentEntities'
import { computeTopicProgress } from '../topics/topicHelpers'
import { Facts } from '../vault/place/Facts'
import { toggleQueryPredicate } from '../vault/querySyntax'
import { useCanvasCopyT } from './canvasCopy'
import { CANVAS_SWATCHES, canvasKindLabelKey, resolveNoteSwatch } from './canvasHelpers'

const AssetInspector = lazy(() => import('../vault/AssetInspector').then((m) => ({ default: m.AssetInspector })))

export interface CanvasNodeDetailProps {
  node: CanvasNodeDTO
  asset?: AssetDTO
  topic?: TopicDTO
  digest?: ResearchDigestDTO
  /** What lies in a group. */
  inside?: readonly { id: string; title: string }[]
  readOnly: boolean
  onColor: (color: string) => void
  onOpen: () => void
  onGoTo: (id: string) => void
}

/** The one card that is chosen, beside the board: a file as the library knows it, everything else with what the card has no room for. */
export function CanvasNodeDetail({ node, asset, topic, digest, inside, readOnly, onColor, onOpen, onGoTo }: CanvasNodeDetailProps) {
  const host = useInspectorHost()
  const { locale } = useI18n()
  const { st } = useM13SpatialT()
  const ct = useCanvasCopyT()
  const way = useContext(UNSAFE_NavigationContext)?.navigator
  if (!host) return null
  const title = asset?.title || topic?.name || digest?.title || node.title || st(canvasKindLabelKey(node.kind))
  const entity: AttachedEntity | undefined = node.ref_id && (node.kind === 'topic' || node.kind === 'asset') ? { kind: node.kind, id: node.ref_id, title }
    : node.ref_id && node.kind === 'prototype' ? { kind: 'project', entityType: 'prototype', id: node.ref_id, title } : undefined
  const paint = resolveNoteSwatch(node.color, node.kind)
  const leads = node.kind === 'topic' || node.kind === 'prototype' || node.kind === 'digest'
  const progress = topic && computeTopicProgress(topic)
  const text = topic?.description || digest?.summary_md || node.body_md || ''

  const find = (field: 'tag' | 'color', value: string) => way?.push(buildLibraryUrl({ q: toggleQueryPredicate('', field, value) }))

  const panel = (rest: ReactNode) => (
    <aside className="weft-panel" data-testid="canvas-node-detail" aria-label={title}>
      <h2 className="weft-panel-name pt-1">{title}</h2>
      <p className="weft-panel-sub">{st(canvasKindLabelKey(node.kind))}</p>
      {rest}
    </aside>
  )
  return (
    <InspectorContent title={title} entity={entity}>
      {node.kind === 'asset' && asset ? (
        <Suspense fallback={<div aria-busy="true" className="p-4"><Skeleton shape="block" w="100%" h={140} radius={6} /></div>}>
          <AssetInspector assetId={asset.id} initialAsset={asset} readOnly={readOnly} onOpenLightbox={onOpen} onFilterByTag={(tag) => find('tag', tag)} onFilterByColor={(hex) => find('color', hex)} />
        </Suspense>
      ) : panel(
        <>
          {node.kind !== 'prototype' && !readOnly && (
            <div className="mt-2 -ml-1.5 flex items-center" role="radiogroup" aria-label={ct('color')}>
              {node.kind !== 'note' && <button type="button" role="radio" aria-checked={!paint} className="weft-dot-pick" data-plain="" aria-label={ct('noColor')} title={ct('noColor')} onClick={() => onColor('')} />}
              {CANVAS_SWATCHES.map(({ id, hex }) => <button key={id} type="button" role="radio" aria-checked={paint?.id === id} className="weft-dot-pick" style={{ color: hex }} aria-label={getSwatchLabel(hex, locale)} title={getSwatchLabel(hex, locale)} onClick={() => onColor(id)} />)}
            </div>
          )}
          {progress && progress.totalModules > 0 && <Facts rows={[[locale === 'zh-CN' ? '进度' : 'Progress', ct('parts', { done: progress.doneModules, total: progress.totalModules })]]} />}
          {leads && <button type="button" className="weft-panel-go mt-4 w-full" data-testid="canvas-node-detail-open" onClick={onOpen}>{ct('open')}<ArrowUpRight size={14} strokeWidth={1.9} /></button>}
          {node.kind !== 'prototype' && text.trim() && <div className="mt-4 text-[13.5px]"><WeftMarkdown content={text} compact showToolbar={false} hideMeta testId="canvas-node-detail-text" /></div>}
          {inside && (
            <section className="weft-panel-part mt-4">
              <h3>{ct('inGroup', { count: inside.length })}</h3>
              {inside.length ? <div className="weft-panel-rows">{inside.map((item) => <button key={item.id} type="button" className="weft-menu-row min-w-0" onClick={() => onGoTo(item.id)}><span className="min-w-0 flex-1 truncate">{item.title}</span></button>)}</div> : <p className="weft-panel-none">{ct('emptyGroup')}</p>}
            </section>
          )}
        <ReviewHistory target={node.id}/>
        </>,
      )}
    </InspectorContent>
  )
}
