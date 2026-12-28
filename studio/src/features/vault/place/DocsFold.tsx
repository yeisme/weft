import { useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { addProjectAsset, listProjects } from '../../../api/endpoints/projects'
import type { AssetDTO } from '../../../api/types.gen'
import { formatActionError } from '../../../api/errorMessage'
import { DocsIcon } from '../../../components/icons/places'
import { Picker } from '../../../components/ui/Picker'
import { useI18n } from '../../../i18n'
import { ago } from '../../../i18n/ago'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { Fold } from './Fold'

function OpenDoc({ id, children }: { id: string; children: React.ReactNode }) {
  const navigate = useNavigate()
  return <button type="button" className="weft-menu-row" onClick={() => navigate(`/build/${encodeURIComponent(id)}`)}>{children}</button>
}

/** The documents that use it, and a way to use it in one more. */
export function DocsFold({ asset, readOnly }: { asset: AssetDTO; readOnly: boolean }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const routed = useInRouterContext()
  const addRef = useRef<HTMLButtonElement>(null)
  const [picking, setPicking] = useState(false)
  const docs = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal), staleTime: 30_000, retry: false })
  const all = useMemo(() => docs.data?.items ?? [], [docs.data])
  const used = all.filter((doc) => asset.project_ids?.includes(doc.id))
  const add = async (id: string) => {
    const { pushToast } = useUIStore.getState()
    try {
      await addProjectAsset(id, { asset_id: asset.id, role: 'inspiration' })
      for (const queryKey of [queryKeys.projectsAll, queryKeys.vaultAsset(asset.id), queryKeys.vaultAssetsAll]) void qc.invalidateQueries({ queryKey })
      pushToast({ tone: 'success', title: zh ? `已放进「${all.find((doc) => doc.id === id)?.title ?? ''}」` : `Added to “${all.find((doc) => doc.id === id)?.title ?? ''}”` })
    } catch (err) {
      pushToast({ tone: 'error', ...formatActionError(err, t('common.actionFailed')) })
    }
  }
  return (
    <Fold id="docs" title={zh ? '用在哪些文档' : 'Used in'} hint={asset.project_ids?.length || undefined}>
      {docs.isError ? (
        <p className="weft-panel-none">{t('inspector.projectsUnavailable')} <button type="button" data-testid="inspector-projects-retry" onClick={() => void docs.refetch()}>{t('common.refresh')}</button></p>
      ) : (
        <div className="weft-panel-rows">
          {used.map((doc) => {
            const inside = <><DocsIcon size={17} /><span className="min-w-0 flex-1 truncate">{doc.title}</span><small>{ago(doc.updated_at, zh)}</small></>
            return routed ? <OpenDoc key={doc.id} id={doc.id}>{inside}</OpenDoc> : <div key={doc.id} className="weft-menu-row">{inside}</div>
          })}
          {!used.length && <p className="weft-panel-none">{zh ? '还没用在文档里' : 'Not used in a document yet'}</p>}
          {!readOnly && <button ref={addRef} type="button" className="weft-tool" aria-expanded={picking} onClick={() => setPicking((on) => !on)}><Plus size={14} strokeWidth={2} aria-hidden="true" />{zh ? '放进文档' : 'Add to a document'}</button>}
        </div>
      )}
      <Picker open={picking} anchorRef={addRef} onClose={() => setPicking(false)} name="docs" label={zh ? '放进文档' : 'Add to a document'} placeholder={zh ? '找文档' : 'Find a document'} empty={zh ? '还没有文档' : 'No documents yet'}
        options={all.map((doc) => ({ id: doc.id, label: doc.title, icon: <DocsIcon size={16} />, hint: ago(doc.updated_at, zh), has: asset.project_ids?.includes(doc.id) ? 'all' : undefined }))}
        onPick={(option) => { if (!option.has) void add(option.id) }} />
    </Fold>
  )
}
