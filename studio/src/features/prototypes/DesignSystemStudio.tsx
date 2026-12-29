import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, FileJson2, Trash2 } from 'lucide-react'
import { deleteDesignSystem, listDesignSystems, prototypeQueryKeys, updateDesignSystem, type DesignSystemDTO } from '../../api/endpoints/prototypes'
import { formatActionError } from '../../api/errorMessage'
import { Kinds } from '../../components/page/PageBar'
import { Question } from '../../components/page/Question'
import { AsyncState } from '../../components/ui/AsyncState'
import type { ContextMenuItem } from '../../components/ui/ContextMenu'
import { PageFrame } from '../../components/ui/PageFrame'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import '../ai/v3InteropCraft.css'
import { DesignSpecimenBoard } from './DesignSpecimenBoard'
import { DtcgBrandModal } from './DtcgBrandModal'
import { DtcgTokensPane } from './DtcgTokensPane'
import { NewDesignSystemModal } from './NewDesignSystemModal'

interface Draft { md: string; css: string }
type View = 'look' | 'md' | 'css' | 'dtcg'

/** Its ground, its ink and its colours, as they lie on each other. */
function SystemPicture({ ds }: { ds: DesignSystemDTO }) {
  const c = ds.tokens?.colors ?? {}
  const strip = [c.primary, c.accent !== c.primary ? c.accent : undefined, c.surface, c.ink_muted].filter(Boolean)
  return (
    <span className="weft-system" style={{ color: c.ink, background: c.bg, fontFamily: ds.tokens?.typography?.display_font }} aria-hidden="true">
      <b>Aa</b><span>{strip.map((hex, i) => <i key={i} style={{ background: hex }} />)}</span>
    </span>
  )
}

/** The design systems side by side; the one that is chosen is shown below, as a specimen and as the files behind it. */
export function DesignSystemStudio({ onBack }: { onBack?: () => void }) {
  const t = useProtoPlaybookT()
  const tv = useV3InteropT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const qc = useQueryClient()
  const query = useQuery({ queryKey: prototypeQueryKeys.designSystems, queryFn: ({ signal }) => listDesignSystems(signal) })
  const systems = query.data?.items ?? []
  const [chosenId, setChosenId] = useState('')
  const [view, setView] = useState<View>('look')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [making, setMaking] = useState(false)
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState(false)

  const chosen = systems.find((s) => s.id === chosenId) ?? systems[0] ?? null
  // The first one is held on to, so a list that comes back in another order does not swap it away.
  if (!chosenId && chosen) setChosenId(chosen.id)

  // A draft belongs to the system and the revision it was typed for, so no text ever lands under another one.
  const key = chosen ? `${chosen.id}@${chosen.revision}` : ''
  const { md, css } = drafts[key] ?? { md: chosen?.design_md ?? '', css: chosen?.tokens_css ?? '' }
  const changed = Boolean(chosen) && (md !== (chosen!.design_md ?? '') || css !== (chosen!.tokens_css ?? ''))
  const type = (part: Partial<Draft>) => setDrafts((was) => ({ ...was, [key]: { md, css, ...part } }))
  const fail = (err: unknown) => pushToast({ tone: 'error', ...formatActionError(err, zh ? '没有成功，请再试一次。' : 'That did not work. Try again.') })
  const refresh = () => qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })

  const save = useMutation({
    mutationFn: () => updateDesignSystem(chosen!.id, { design_md: md, tokens_css: css }),
    onSuccess: () => { void refresh(); pushToast({ tone: 'success', title: zh ? '已保存' : 'Saved' }) },
    onError: fail,
  })
  const remove = useMutation({ mutationFn: (id: string) => deleteDesignSystem(id), onSuccess: () => { void refresh(); setChosenId('') }, onError: fail })
  const copy = (text: string) => void host.copyText(text).then(() => pushToast({ tone: 'success', title: t('proto.copied') }), fail)

  const menu: ContextMenuItem[] = chosen ? [
    { id: 'md', label: t('ds.copyMd'), icon: <Copy size={16} />, onSelect: () => copy(md) },
    { id: 'css', label: t('ds.copyCss'), icon: <Copy size={16} />, onSelect: () => copy(css) },
    ...(readOnly || chosen.source_kind === 'builtin' ? [] : [{ id: 'line', divider: true }, { id: 'delete', label: tv('spec.delete', { name: chosen.name }), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(true) }]),
  ] : []

  return (
    <PageFrame testId="design-system-studio" title={chosen?.name ?? t('proto.tabDesignSystems')} menu={menu}
      way={onBack ? [{ id: 'prototypes', label: t('proto.title'), onClick: onBack }] : []}
      main={readOnly ? undefined : { label: t('ds.extractModalTitle'), onClick: () => setMaking(true), testId: 'ds-open-extract-btn' }}
      toolbar={<Kinds<View> label={zh ? '看什么' : 'What to see'} value={view} onChange={setView} options={[
        { value: 'look', label: t('ds.specimenTitle'), testId: 'ds-tab-look' }, { value: 'md', label: 'DESIGN.md', testId: 'ds-tab-md' }, { value: 'css', label: 'tokens.css', testId: 'ds-tab-css' }, { value: 'dtcg', label: 'tokens.json', testId: 'ds-code-tab-dtcg' },
      ]} />}
      actions={
        <>
          {changed && !readOnly && <button type="button" className="weft-tool" data-testid="ds-save" disabled={save.isPending} onClick={() => save.mutate()}><Check size={16} strokeWidth={2} /><span>{zh ? '保存修改' : 'Save changes'}</span></button>}
          {!readOnly && <button type="button" className="weft-tool" data-testid="ds-open-dtcg-btn" onClick={() => setImporting(true)}><FileJson2 size={16} strokeWidth={1.8} /><span>{zh ? '导入' : 'Import'}</span></button>}
        </>
      }>
      <AsyncState isLoading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()}>
        <div role="group" aria-label={t('proto.tabDesignSystems')} className="weft-samples weft-systems">
          {systems.map((ds) => (
            <button key={ds.id} type="button" className="weft-sample" aria-pressed={ds.id === chosen?.id} data-testid={`ds-card-${ds.slug}`} title={ds.summary || ds.category} onClick={() => setChosenId(ds.id)}>
              <SystemPicture ds={ds} />
              <span className="weft-sample-name"><span className="truncate">{ds.name}</span>{ds.is_default && <small>{tv('spec.default')}</small>}</span>
            </button>
          ))}
        </div>
        {chosen && (view === 'look' ? <DesignSpecimenBoard ds={chosen} /> : view === 'dtcg' ? <DtcgTokensPane designSystemId={chosen.id} revision={chosen.revision} /> : (
          <textarea className="weft-filetext" spellCheck={false} readOnly={readOnly} aria-label={view === 'md' ? 'DESIGN.md' : 'tokens.css'} value={view === 'md' ? md : css} onChange={(e) => type(view === 'md' ? { md: e.target.value } : { css: e.target.value })} />
        ))}
      </AsyncState>
      <DtcgBrandModal open={importing} onClose={() => setImporting(false)} onCreated={(ds) => setChosenId(ds.id)} />
      {making && <NewDesignSystemModal onClose={() => setMaking(false)} onMade={(ds) => { setMaking(false); setChosenId(ds.id) }} />}
      {deleting && chosen && (
        <Question testId="ds-delete" title={zh ? `删除「${chosen.name}」？` : `Delete “${chosen.name}”?`} yes={zh ? '删除' : 'Delete'} onNo={() => setDeleting(false)}
          body={zh ? '用它做的原型还在，只是不能再换回这套设计。' : 'Prototypes made with it stay, but they cannot go back to it.'} onYes={() => { setDeleting(false); remove.mutate(chosen.id) }} />
      )}
    </PageFrame>
  )
}
