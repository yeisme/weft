import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AppWindow, SwatchBook, Trash2 } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { deletePrototype, listDesignSystems, listPrototypes, prototypeQueryKeys, type PrototypeDTO } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { PrototypesIcon } from '../../components/icons/places'
import { Kinds } from '../../components/page/PageBar'
import { Question } from '../../components/page/Question'
import { useArrowFocus } from '../../components/page/useArrowFocus'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'
import { DesignSystemStudio } from './DesignSystemStudio'
import { NewPrototypeModal } from './NewPrototypeModal'
import { PrototypeCard } from './PrototypeCard'
import { prototypeCardCopy } from './prototypeCardCopy'
import { PROTOTYPE_KINDS } from './prototypeKinds'
import './prototypesCraft.css'

/** Everything that was made to be looked at and clicked through, as a wall of its screens. The design systems are behind `?view=systems`. */
export function PrototypesPage() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const [kind, setKind] = useState('')
  const [words, setWords] = useState('')
  const [making, setMaking] = useState(false)
  const [deleting, setDeleting] = useState<PrototypeDTO | null>(null)
  const menu = useContextMenu<PrototypeDTO>()
  const wall = useRef<HTMLDivElement>(null)
  useArrowFocus(wall)

  const query = useQuery({ queryKey: prototypeQueryKeys.prototypes(''), queryFn: ({ signal }) => listPrototypes({}, signal) })
  const systemsQuery = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal) })
  const all = query.data?.items ?? []
  const systems = systemsQuery.data?.items ?? []
  const remove = useMutation({
    mutationFn: (id: string) => deletePrototype(id),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['prototypes'] }); pushToast({ tone: 'info', title: zh ? '已删除原型' : 'Prototype deleted' }) },
    onError: (err) => pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有删掉，请再试一次。' : 'That did not work. Try again.') }),
  })

  const wanted = words.trim().toLowerCase()
  const shown = all.filter((item) => (!kind || item.artifact_kind === kind) && (!wanted || [item.title, item.summary, ...(item.tags ?? [])].join(' ').toLowerCase().includes(wanted)))
  const kinds = Object.keys(PROTOTYPE_KINDS).filter((value) => all.some((item) => item.artifact_kind === value))
  const make = { label: t('proto.newBtn'), onClick: () => setMaking(true), testId: 'proto-new-btn' }
  const chosen = menu.menu.data
  const sheet = making && <NewPrototypeModal systems={systems} onClose={() => setMaking(false)} onMade={(made) => { setMaking(false); navigate(`/prototypes/${made.id}`) }} />
  if (params.get('view') === 'systems') return <DesignSystemStudio onBack={() => navigate('/prototypes')} />

  return (
    <PageFrame testId="prototypes-page" title={t('proto.title')} count={shown.length} main={readOnly ? undefined : make}
      search={all.length ? { value: words, onChange: setWords, label: zh ? '搜原型' : 'Search prototypes', testId: 'proto-search' } : undefined}
      toolbar={kinds.length > 1 && <Kinds label={t('proto.fieldKind')} value={kind} onChange={setKind} options={[{ value: '', label: t('proto.kindAll'), testId: 'proto-tab-artifacts' }, ...kinds.map((value) => ({ value, label: t(PROTOTYPE_KINDS[value].label), testId: `proto-kind-${value}` }))]} />}
      actions={<button type="button" className="weft-tool" data-testid="proto-tab-ds" onClick={() => setParams({ view: 'systems' })}><SwatchBook size={16} strokeWidth={1.8} /><span>{t('proto.tabDesignSystems')}</span></button>}>
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        {!all.length ? (
          <EmptyState variant="region" testId="prototypes-empty" icon={<PrototypesIcon size={30} />} title={t('proto.emptyTitle')} body={t('proto.emptyDesc')} action={readOnly ? undefined : { label: make.label, onClick: make.onClick }} />
        ) : !shown.length ? (
          <EmptyState icon={<PrototypesIcon size={30} />} title={zh ? '没有找到' : 'Nothing found'} action={{ label: zh ? '看全部原型' : 'Show all prototypes', onClick: () => { setWords(''); setKind('') } }} />
        ) : (
          <div ref={wall} className="weft-wall" data-testid="proto-wall">
            {shown.map((item) => <PrototypeCard key={item.id} item={item} onOpen={() => navigate(`/prototypes/${item.id}`)} onMenu={(at) => menu.openAt(at.x, at.y, item)} />)}
          </div>
        )}
      </AsyncState>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen && prototypeCardCopy(chosen, locale).title} testId="proto-menu" items={chosen ? [
        { id: 'open', label: zh ? '打开' : 'Open', icon: <AppWindow size={16} />, onSelect: () => navigate(`/prototypes/${chosen.id}`) },
        ...(readOnly ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: zh ? '删除' : 'Delete', icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) }]),
      ] : []} />
      {deleting && (
        <Question testId="proto-delete" title={zh ? `删除「${prototypeCardCopy(deleting, locale).title}」？` : `Delete “${prototypeCardCopy(deleting, locale).title}”?`} yes={zh ? '删除' : 'Delete'} onNo={() => setDeleting(null)}
          body={zh ? '它的界面、批注和历史版本都会删掉，不能撤销。' : 'Its screens, notes and earlier versions are deleted. This cannot be undone.'} onYes={() => { remove.mutate(deleting.id); setDeleting(null) }} />
      )}
      {sheet}
    </PageFrame>
  )
}
