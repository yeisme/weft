import { useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FileJson2, Plus, Sparkles, Trash2 } from 'lucide-react'
import {
  deleteDesignSystem,
  extractDesignSystem,
  listDesignSystems,
  prototypeQueryKeys,
  updateDesignSystem,
  type DesignSystemDTO,
} from '../../api/endpoints/prototypes'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { Modal } from '../../components/ui/Modal'
import { SegmentedPill } from '../../components/ui/SegmentedPill'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useV3InteropT, type V3InteropT } from '../../i18n/v3InteropCopy'
import { useUIStore } from '../../state/ui'
import { CopyButton } from '../ai/V3Primitives'
import '../ai/v3InteropCraft.css'
import { DesignSpecimenBoard } from './DesignSpecimenBoard'
import { systemMetaLabels } from './designSpecimenModel'
import { DtcgBrandModal } from './DtcgBrandModal'
import { DtcgTokensPane } from './DtcgTokensPane'

const FIELD =
  'weft-field at-well w-full rounded-[var(--radius-control-sm)] text-xs text-[var(--ink)] outline-none placeholder:text-[var(--ink-3)]'

/** Up to this many systems the list fits beside the board and stays in view while the board scrolls. */
const STICKY_LIST_MAX = 6

/** Edited spec text, tagged with the system and revision it belongs to. */
interface SpecDraft {
  key: string
  md: string
  css: string
}

/**
 * `/prototypes` → Design systems: pick a system on the left and its live specimen board swaps at once
 * (everything is in the cached list), with DESIGN.md / tokens.css editing and the DTCG export below.
 */
export function DesignSystemStudio() {
  const t = useProtoPlaybookT()
  const tv = useV3InteropT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const { data } = useQuery({
    queryKey: prototypeQueryKeys.designSystems,
    queryFn: ({ signal }) => listDesignSystems(signal),
  })
  const systems = data?.items ?? []

  const [selectedId, setSelectedId] = useState<string>('')
  const [codeTab, setCodeTab] = useState<'md' | 'css' | 'dtcg'>('md')
  const [draft, setDraft] = useState<SpecDraft | null>(null)
  const [extractOpen, setExtractOpen] = useState(false)
  const [dtcgOpen, setDtcgOpen] = useState(false)
  const [extractName, setExtractName] = useState('')
  const [extractQuery, setExtractQuery] = useState('')
  const [importMd, setImportMd] = useState('')

  const selected = systems.find((s) => s.id === selectedId) ?? systems[0] ?? null

  // The first system on the board is pinned, so a refetch that reorders the list never swaps it away.
  if (!selectedId && selected) setSelectedId(selected.id)

  // Derived, not synced in an effect: a draft only counts for the system and revision it was typed for, so
  // the editor can never show (or save) one system's spec under another, and a fresh revision starts clean.
  const draftKey = selected ? `${selected.id}@${selected.revision}` : ''
  const draftMd = draft?.key === draftKey ? draft.md : (selected?.design_md ?? '')
  const draftCss = draft?.key === draftKey ? draft.css : (selected?.tokens_css ?? '')
  const editDraft = (patch: Partial<Pick<SpecDraft, 'md' | 'css'>>) => setDraft({ key: draftKey, md: draftMd, css: draftCss, ...patch })

  const saveMut = useMutation({
    mutationFn: () =>
      selected
        ? updateDesignSystem(selected.id, { design_md: draftMd, tokens_css: draftCss })
        : Promise.reject(new Error('No system selected')),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已保存设计系统规范' : 'Design System saved' })
    },
  })

  const extractMut = useMutation({
    mutationFn: () =>
      extractDesignSystem({
        name: extractName.trim() || undefined,
        query: extractQuery.trim() || undefined,
        design_md: importMd.trim() || undefined,
        locale,
      }),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      setSelectedId(created.id)
      setExtractOpen(false)
      setExtractName('')
      setExtractQuery('')
      setImportMd('')
      pushToast({ tone: 'success', title: created.name })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteDesignSystem(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: prototypeQueryKeys.designSystems })
      setSelectedId('')
    },
  })

  return (
    // pb-28: like the AI hub, the end of the page scrolls fully clear of the floating Agent dock.
    <div className="@container pb-28">
      <div data-testid="design-system-studio" className="grid grid-cols-1 gap-4 @3xl:grid-cols-12">
        <div
          className={`min-w-0 space-y-3 @3xl:col-span-4 ${
            systems.length <= STICKY_LIST_MAX ? '@3xl:sticky @3xl:top-1 @3xl:self-start' : ''
          }`}
        >
          {/* The tab above already names and counts the list; here are only the two ways to add to it. They
              wrap as whole buttons, so neither label breaks or clips in a narrow column. */}
          <div className="flex flex-wrap gap-1.5">
            <Button size="xs" variant="primary" data-testid="ds-open-extract-btn" onClick={() => setExtractOpen(true)}>
              <Plus className="h-3 w-3" />
              <span className="whitespace-nowrap">{t('ds.extractBtn')}</span>
            </Button>
            <Button size="xs" data-testid="ds-open-dtcg-btn" onClick={() => setDtcgOpen(true)}>
              <FileJson2 className="h-3 w-3" />
              <span className="whitespace-nowrap">{tv('dtcg.button')}</span>
            </Button>
          </div>

          <ul className="space-y-2">
            {systems.map((ds, idx) => (
              <SystemCard
                key={ds.id}
                ds={ds}
                index={idx}
                active={selected?.id === ds.id}
                tv={tv}
                onSelect={() => setSelectedId(ds.id)}
                onDelete={ds.source_kind !== 'builtin' ? () => deleteMut.mutate(ds.id) : undefined}
              />
            ))}
          </ul>
        </div>

        <div className="min-w-0 space-y-4 @3xl:col-span-8">
          {selected && (
            <>
              <div className="at-sheet space-y-3 rounded-[16px] border border-[var(--line)] bg-[var(--bg-surface)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <span className="at-kicker">{t('ds.specimenTitle')}</span>
                  <div className="flex items-center gap-1.5">
                    <CopyButton text={draftMd} label={t('ds.copyMd')} />
                    <CopyButton text={draftCss} label={t('ds.copyCss')} />
                  </div>
                </div>
                <DesignSpecimenBoard ds={selected} />
              </div>

              <div className="at-paper space-y-3 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SegmentedPill
                    size="xs"
                    value={codeTab}
                    onChange={setCodeTab}
                    options={[
                      { value: 'md', label: 'DESIGN.md' },
                      { value: 'css', label: 'tokens.css' },
                      { value: 'dtcg', label: 'tokens.json', testId: 'ds-code-tab-dtcg' },
                    ]}
                  />
                  {codeTab !== 'dtcg' && (
                    <Button size="xs" variant="primary" loading={saveMut.isPending} onClick={() => saveMut.mutate()}>
                      {locale === 'zh-CN' ? '保存规范' : 'Save Spec'}
                    </Button>
                  )}
                </div>
                {codeTab === 'dtcg' ? (
                  <DtcgTokensPane designSystemId={selected.id} revision={selected.revision} />
                ) : (
                  <textarea
                    rows={12}
                    value={codeTab === 'md' ? draftMd : draftCss}
                    spellCheck={false}
                    aria-label={codeTab === 'md' ? 'DESIGN.md' : 'tokens.css'}
                    onChange={(e) => editDraft(codeTab === 'md' ? { md: e.target.value } : { css: e.target.value })}
                    className={`${FIELD} rounded-[10px] p-3 font-mono text-[11px] leading-relaxed`}
                  />
                )}
              </div>
            </>
          )}
        </div>

        <DtcgBrandModal open={dtcgOpen} onClose={() => setDtcgOpen(false)} onCreated={(ds) => setSelectedId(ds.id)} />

        <Modal open={extractOpen} onClose={() => setExtractOpen(false)} title={t('ds.extractModalTitle')}>
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="block text-xs font-medium text-[var(--ink-2)]">{t('proto.fieldTitle')}</span>
              <input
                type="text"
                data-testid="ds-extract-name-input"
                value={extractName}
                onChange={(e) => setExtractName(e.target.value)}
                placeholder={locale === 'zh-CN' ? '例如：暖纸 SaaS 规范' : 'e.g. Warm SaaS Tokens'}
                className={`${FIELD} h-8 px-2.5`}
              />
            </label>
            <label className="block space-y-1">
              <span className="block text-xs font-medium text-[var(--ink-2)]">{t('ds.extractQuery')}</span>
              <input
                type="text"
                data-testid="ds-extract-query-input"
                value={extractQuery}
                onChange={(e) => setExtractQuery(e.target.value)}
                placeholder="tag:style:minimal"
                className={`${FIELD} h-8 px-2.5`}
              />
            </label>
            <label className="block space-y-1">
              <span className="block text-xs font-medium text-[var(--ink-2)]">{t('ds.importBtn')}</span>
              <textarea
                rows={5}
                data-testid="ds-import-md-input"
                value={importMd}
                onChange={(e) => setImportMd(e.target.value)}
                placeholder={t('ds.importMdPlaceholder')}
                className={`${FIELD} p-2.5 font-mono text-[11px]`}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setExtractOpen(false)}>
                {locale === 'zh-CN' ? '取消' : 'Cancel'}
              </Button>
              <Button variant="primary" data-testid="ds-extract-submit-btn" loading={extractMut.isPending} onClick={() => extractMut.mutate()}>
                <Sparkles className="h-3.5 w-3.5" />
                <span>{t('ds.extractSubmit')}</span>
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </div>
  )
}

/** A design system in the list: its palette as a printed strip, name, summary and mode; lit while selected. */
function SystemCard({
  ds,
  index,
  active,
  tv,
  onSelect,
  onDelete,
}: {
  ds: DesignSystemDTO
  index: number
  active: boolean
  tv: V3InteropT
  onSelect: () => void
  onDelete?: () => void
}) {
  const c = ds.tokens?.colors ?? {}
  const strip = [c.bg, c.surface, c.primary, c.accent && c.accent !== c.primary ? c.accent : undefined, c.ink].filter(
    (hex): hex is string => Boolean(hex),
  )
  return (
    <li className="group relative v3-rise" style={{ '--v3-i': index } as CSSProperties}>
      <button
        type="button"
        aria-pressed={active}
        data-testid={`ds-card-${ds.slug}`}
        onClick={onSelect}
        className={`v3-lift flex w-full cursor-pointer gap-3 rounded-[12px] border p-2.5 text-left ${
          active ? 'v3-selected border-[var(--signal-border)] bg-[var(--bg-elevated)]' : 'at-paper border-[var(--line)] bg-[var(--bg-surface)]'
        }`}
      >
        <span aria-hidden="true" className="flex h-[52px] w-9 shrink-0 flex-col overflow-hidden rounded-[7px] shadow-[0_0_0_1px_var(--line)]">
          {strip.map((hex, i) => (
            <span key={`${hex}-${i}`} className="block flex-1" style={{ backgroundColor: hex }} />
          ))}
        </span>
        <span className="min-w-0 flex-1 space-y-0.5 pr-6">
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-[12.5px] font-semibold text-[var(--ink)]">{ds.name}</span>
            {ds.is_default && <Badge tone="signal">{tv('spec.default')}</Badge>}
          </span>
          <span className="line-clamp-2 text-[11px] leading-snug text-[var(--ink-2)]">{ds.summary || ds.category}</span>
          <span className="block text-[10px] text-[var(--ink-3)]">
            {[...systemMetaLabels(ds, tv), tv('lint.revision', { rev: ds.revision })].join(' · ')}
          </span>
        </span>
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={tv('spec.delete', { name: ds.name })}
          onClick={onDelete}
          className="absolute right-2 top-2 cursor-pointer rounded-[6px] p-1 text-[var(--ink-3)] opacity-0 transition-opacity duration-[var(--dur-micro)] hover:text-[var(--danger)] focus-visible:opacity-100 group-hover:opacity-100"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  )
}
