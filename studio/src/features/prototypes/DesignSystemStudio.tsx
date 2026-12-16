import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Palette, Plus, Sparkles, Trash2 } from 'lucide-react'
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
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

function SpecimenPreview({ ds }: { ds: DesignSystemDTO }) {
  const c = ds.tokens?.colors ?? {}
  const bg = c.bg || '#ffffff'
  const surface = c.surface || '#f8fafc'
  const ink = c.ink || '#0f172a'
  const inkMuted = c.ink_muted || '#64748b'
  const primary = c.primary || '#18181b'
  const primaryFg = c.primary_fg || '#ffffff'
  const line = c.line || 'rgba(15,23,42,0.12)'
  const radiusCard = ds.tokens?.shape?.radius_md || ds.tokens?.shape?.radius_lg || '12px'
  const radiusBtn = ds.tokens?.shape?.radius_sm || '8px'

  return (
    <div
      data-testid="ds-specimen-preview"
      style={{ backgroundColor: bg, color: ink, borderColor: line, borderRadius: radiusCard }}
      className="border p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold">{ds.name}</div>
          <div style={{ color: inkMuted }} className="text-[11px]">
            {ds.summary || ds.category}
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          {[bg, surface, primary, ink].map((hex, i) => (
            <span
              key={`${hex}-${i}`}
              title={hex}
              style={{ backgroundColor: hex, borderColor: line }}
              className="h-4 w-4 rounded-full border"
            />
          ))}
        </div>
      </div>

      <div
        style={{ backgroundColor: surface, borderColor: line, borderRadius: radiusCard }}
        className="border p-3 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium">Specimen Card · {ds.tokens?.color_mode || 'light'}</span>
          <span
            style={{ backgroundColor: primary, color: primaryFg, borderRadius: radiusBtn }}
            className="px-2 py-0.5 text-[10px] font-medium"
          >
            Primary Action
          </span>
        </div>
        <p style={{ color: inkMuted }} className="text-[11px] leading-relaxed">
          Semantic tokens drive live 0ms preview swaps across every prototype screen without external CDNs.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span
            style={{ backgroundColor: bg, color: ink, borderColor: line, borderRadius: radiusBtn }}
            className="border px-2.5 py-1 text-[11px]"
          >
            Secondary Button
          </span>
          <span
            style={{ backgroundColor: bg, color: inkMuted, borderColor: line, borderRadius: radiusBtn }}
            className="border px-2.5 py-1 text-[11px] font-mono"
          >
            {ds.tokens?.typography?.body_font?.split(',')[0]?.replace(/"/g, '') || 'Inter'}
          </span>
        </div>
      </div>
    </div>
  )
}

export function DesignSystemStudio() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const { data } = useQuery({
    queryKey: prototypeQueryKeys.designSystems,
    queryFn: ({ signal }) => listDesignSystems(signal),
  })
  const systems = data?.items ?? []

  const [selectedId, setSelectedId] = useState<string>('')
  const [codeTab, setCodeTab] = useState<'md' | 'css'>('md')
  const [draftMd, setDraftMd] = useState('')
  const [draftCss, setDraftCss] = useState('')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [extractOpen, setExtractOpen] = useState(false)
  const [extractName, setExtractName] = useState('')
  const [extractQuery, setExtractQuery] = useState('')
  const [importMd, setImportMd] = useState('')

  const selected = systems.find((s) => s.id === selectedId) ?? systems[0] ?? null

  useEffect(() => {
    if (!selected) return
    const timer = window.setTimeout(() => {
      setSelectedId(selected.id)
      setDraftMd(selected.design_md || '')
      setDraftCss(selected.tokens_css || '')
    }, 0)
    return () => window.clearTimeout(timer)
  }, [selected])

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

  const handleCopy = async (label: string, text: string) => {
    await host.copyText(text).catch(() => {})
    setCopiedKey(label)
    setTimeout(() => setCopiedKey((cur) => (cur === label ? null : cur)), 1600)
  }

  return (
    <div data-testid="design-system-studio" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <div className="space-y-3 lg:col-span-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--ink-2)]">
            {t('proto.tabDesignSystems')} ({systems.length})
          </span>
          <Button
            size="xs"
            variant="primary"
            data-testid="ds-open-extract-btn"
            onClick={() => setExtractOpen(true)}
          >
            <Plus className="h-3 w-3" />
            <span>{t('ds.extractBtn')}</span>
          </Button>
        </div>

        <div className="space-y-2">
          {systems.map((ds) => {
            const active = selected?.id === ds.id
            const colors = ds.tokens?.colors ?? {}
            return (
              <div
                key={ds.id}
                data-testid={`ds-card-${ds.slug}`}
                onClick={() => setSelectedId(ds.id)}
                className={`group flex cursor-pointer items-start justify-between gap-2 rounded-[12px] border p-3 transition-colors duration-[var(--dur-micro)] ${
                  active
                    ? 'border-[var(--signal-border)] bg-[var(--signal-bg)]'
                    : 'border-[var(--line)] bg-[var(--bg-surface)] hover:border-[var(--line-strong)]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Palette className="h-3.5 w-3.5 shrink-0 text-[var(--ink-2)]" />
                    <span className="truncate text-xs font-semibold text-[var(--ink)]">{ds.name}</span>
                    {ds.is_default && <Badge tone="signal">Default</Badge>}
                  </div>
                  <p className="line-clamp-2 text-[11px] text-[var(--ink-2)]">{ds.summary || ds.category}</p>
                  <div className="flex items-center gap-1 pt-0.5">
                    {[colors.bg, colors.surface, colors.primary, colors.ink]
                      .filter(Boolean)
                      .map((hex, idx) => (
                        <span
                          key={`${ds.id}-sw-${idx}`}
                          style={{ backgroundColor: hex }}
                          className="h-3 w-3 rounded-full border border-[var(--line-strong)]"
                        />
                      ))}
                    <span className="ml-1 font-mono text-[10px] text-[var(--ink-3)]">
                      {ds.tokens?.color_mode || 'light'}
                    </span>
                  </div>
                </div>
                {ds.source_kind !== 'builtin' && (
                  <button
                    type="button"
                    aria-label="Delete design system"
                    onClick={(e) => {
                      e.stopPropagation()
                      deleteMut.mutate(ds.id)
                    }}
                    className="rounded p-1 text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>

      <div className="space-y-4 lg:col-span-8">
        {selected && (
          <>
            <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[var(--ink)]">{t('ds.specimenTitle')}</div>
                <div className="flex items-center gap-2">
                  <Button size="xs" onClick={() => handleCopy('md', draftMd)}>
                    {copiedKey === 'md' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === 'md' ? t('proto.copied') : t('ds.copyMd')}</span>
                  </Button>
                  <Button size="xs" onClick={() => handleCopy('css', draftCss)}>
                    {copiedKey === 'css' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedKey === 'css' ? t('proto.copied') : t('ds.copyCss')}</span>
                  </Button>
                </div>
              </div>
              <SpecimenPreview ds={selected} />
            </div>

            <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SegmentedPill
                  size="xs"
                  value={codeTab}
                  onChange={setCodeTab}
                  options={[
                    { value: 'md', label: 'DESIGN.md' },
                    { value: 'css', label: 'tokens.css' },
                  ]}
                />
                <Button
                  size="xs"
                  variant="primary"
                  loading={saveMut.isPending}
                  onClick={() => saveMut.mutate()}
                >
                  {locale === 'zh-CN' ? '保存规范' : 'Save Spec'}
                </Button>
              </div>
              <textarea
                rows={12}
                value={codeTab === 'md' ? draftMd : draftCss}
                onChange={(e) => (codeTab === 'md' ? setDraftMd(e.target.value) : setDraftCss(e.target.value))}
                className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
              />
            </div>
          </>
        )}
      </div>

      <Modal
        open={extractOpen}
        onClose={() => setExtractOpen(false)}
        title={t('ds.extractModalTitle')}
      >
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('proto.fieldTitle')}
            </label>
            <input
              type="text"
              data-testid="ds-extract-name-input"
              value={extractName}
              onChange={(e) => setExtractName(e.target.value)}
              placeholder={locale === 'zh-CN' ? '例如：暖纸 SaaS 规范' : 'e.g. Warm SaaS Tokens'}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('ds.extractQuery')}
            </label>
            <input
              type="text"
              data-testid="ds-extract-query-input"
              value={extractQuery}
              onChange={(e) => setExtractQuery(e.target.value)}
              placeholder="tag:style:minimal"
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('ds.importBtn')}
            </label>
            <textarea
              rows={5}
              data-testid="ds-import-md-input"
              value={importMd}
              onChange={(e) => setImportMd(e.target.value)}
              placeholder={t('ds.importMdPlaceholder')}
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2.5 font-mono text-[11px] text-[var(--ink)] outline-none focus:border-[var(--line-strong)]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setExtractOpen(false)}>
              {locale === 'zh-CN' ? '取消' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              data-testid="ds-extract-submit-btn"
              loading={extractMut.isPending}
              onClick={() => extractMut.mutate()}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('ds.extractSubmit')}</span>
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
