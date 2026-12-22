import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CheckSquare, Copy, Layers, Plus, Star, Trash2 } from 'lucide-react'
import {
  createPatternCard,
  deletePatternCard,
  type PatternCardDTO,
} from '../../api/endpoints/playbook'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { Tooltip } from '../../components/ui/Tooltip'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

const STATE_LABELS: Record<string, { zh: string; en: string }> = {
  default: { zh: '默认态', en: 'Default' },
  empty: { zh: '空态', en: 'Empty' },
  error: { zh: '错误态', en: 'Error' },
  loading: { zh: '加载态', en: 'Loading' },
}

function formatStateLabel(stateKey: string, zh: boolean): string {
  const mapped = STATE_LABELS[stateKey.toLowerCase()]
  return mapped ? (zh ? mapped.zh : mapped.en) : stateKey
}

function formatPatternAsPrd(card: PatternCardDTO): string {
  const lines = [
    `## ${card.title}`,
    '',
    card.summary || '',
    '',
    '### User Flow',
    ...(card.user_flow ?? []).map((step, i) => `${i + 1}. ${step}`),
    '',
    '### States',
    ...Object.entries(card.states_matrix ?? {}).map(([k, v]) => `- **${k}**: ${v}`),
    '',
    '### Acceptance Criteria',
    ...(card.acceptance ?? []).map((a) => `- [ ] ${a}`),
  ]
  if (card.tags?.length) lines.push('', `Tags: ${card.tags.join(', ')}`)
  return lines.join('\n').trim()
}

export function PatternCardList({
  items,
  onSelectTag,
}: {
  items: PatternCardDTO[]
  onSelectTag: (tag: string) => void
}) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [summary, setSummary] = useState('')
  const [flowRaw, setFlowRaw] = useState('')
  const [acceptRaw, setAcceptRaw] = useState('')
  const [tagsRaw, setTagsRaw] = useState('feature:onboarding, pattern:progressive-disclosure')

  const createMut = useMutation({
    mutationFn: () =>
      createPatternCard({
        title: title.trim() || (zh ? '未命名功能模式卡' : 'Untitled Pattern Card'),
        summary: summary.trim() || undefined,
        user_flow: flowRaw
          .split(/\n|->/)
          .map((s) => s.trim())
          .filter(Boolean),
        states_matrix: { default: 'Primary flow ready', empty: 'Clear onboarding CTA', error: 'Inline recovery' },
        acceptance: acceptRaw
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        tags: tagsRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        rating: 4,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
      setCreateOpen(false)
      setTitle('')
      setSummary('')
      setFlowRaw('')
      setAcceptRaw('')
      pushToast({ tone: 'success', title: zh ? '已沉淀功能模式卡' : 'Pattern Card saved' })
    },
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deletePatternCard(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
    },
  })

  const handleCopy = async (card: PatternCardDTO) => {
    await host.copyText(formatPatternAsPrd(card)).catch(() => {})
    setCopiedId(card.id)
    setTimeout(() => setCopiedId((cur) => (cur === card.id ? null : cur)), 1500)
  }

  return (
    <div data-testid="playbook-patterns-panel" className="space-y-3">
      <div className="flex justify-end">
        <Button size="xs" variant="secondary" data-testid="pb-new-pattern-btn" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3 w-3" />
          <span>{t('pb.newPattern')}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title={zh ? '暂无匹配的功能模式卡' : 'No matching pattern cards'}
          action={{ label: t('pb.newPattern'), onClick: () => setCreateOpen(true) }}
        />
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-3.5 @min-[620px]:grid-cols-2">
            {items.map((card) => {
              const stateKeys = Object.keys(card.states_matrix ?? {})
              const acceptanceCount = (card.acceptance ?? []).length
              const deleteLabel = zh ? `删除模式卡「${card.title}」` : `Delete ${card.title}`
              return (
                <article
                  key={card.id}
                  data-testid={`pb-pattern-card-${card.slug}`}
                  className="l8-recipe-card group flex flex-col justify-between space-y-3.5 rounded-[var(--radius-card,14px)] border border-[var(--line)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-card)]"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-[var(--ink)]">{card.title}</h3>
                        {card.summary && (
                          <p className="mt-1 text-xs leading-relaxed text-[var(--ink-2)]">{card.summary}</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {card.rating > 0 && (
                          <span
                            aria-label={zh ? `评分 ${card.rating}` : `Rating ${card.rating}`}
                            className="inline-flex items-center gap-1 text-[11px] font-medium tabular-nums text-[var(--star)]"
                          >
                            <Star className="h-3 w-3 fill-current" />
                            <span>{card.rating}</span>
                          </span>
                        )}
                        <Tooltip label={zh ? '删除模式卡' : 'Delete pattern card'}>
                          <button
                            type="button"
                            aria-label={deleteLabel}
                            onClick={() => deleteMut.mutate(card.id)}
                            className="rounded-[var(--radius-chip,6px)] p-1 text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--danger-bg)] hover:text-[var(--danger)] group-hover:opacity-100 focus-visible:opacity-100 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </Tooltip>
                      </div>
                    </div>

                    {(card.user_flow ?? []).length > 0 && (
                      <ol
                        data-testid={`pb-pattern-flow-${card.slug}`}
                        className="space-y-1.5 pl-1 text-xs leading-relaxed text-[var(--ink-2)]"
                      >
                        {card.user_flow.slice(0, 4).map((step, i) => (
                          <li key={i} className="flex items-baseline gap-2.5">
                            <span className="l8-playbook-step-number w-4 shrink-0 text-right text-[11px] font-medium tabular-nums text-[var(--ink-3)]">
                              {i + 1}.
                            </span>
                            <span className="min-w-0 flex-1 text-[var(--ink)]">{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}

                    {(stateKeys.length > 0 || acceptanceCount > 0) && (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--ink-3)]">
                        {stateKeys.length > 0 && (
                          <span>{stateKeys.map((st) => formatStateLabel(st, zh)).join(' · ')}</span>
                        )}
                        {stateKeys.length > 0 && acceptanceCount > 0 && <span aria-hidden="true">·</span>}
                        {acceptanceCount > 0 && (
                          <span className="inline-flex items-center gap-1 tabular-nums text-[var(--ok)]">
                            <CheckSquare className="h-3 w-3 shrink-0" />
                            <span>{zh ? `${acceptanceCount} 项验收` : `${acceptanceCount} checks`}</span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
                    <div
                      data-testid={`pb-pattern-tags-${card.slug}`}
                      className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] text-[var(--ink-3)]"
                    >
                      {(card.tags ?? []).slice(0, 4).map((tag, idx) => (
                        <span key={tag} className="inline-flex items-center gap-1.5">
                          {idx > 0 && <span aria-hidden="true">·</span>}
                          <button
                            type="button"
                            onClick={() => onSelectTag(tag)}
                            className="font-mono text-[11px] text-[var(--ink-2)] transition-colors hover:text-[var(--signal)] cursor-pointer"
                          >
                            #{tag}
                          </button>
                        </span>
                      ))}
                    </div>
                    <Button size="xs" variant="ghost" onClick={() => handleCopy(card)}>
                      {copiedId === card.id ? (
                        <Check className="h-3 w-3 text-[var(--ok)]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedId === card.id ? t('proto.copied') : t('pb.copyAsPrd')}</span>
                    </Button>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title={t('pb.newPattern')}>
        <div className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {t('proto.fieldTitle')}
            </label>
            <input
              type="text"
              data-testid="pb-pattern-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={zh ? '例如：双轨切换定价矩阵' : 'e.g. Dual-Cycle Pricing Matrix'}
              className="weft-field h-8 w-full rounded-[var(--radius-control,10px)] px-2.5 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {zh ? '核心模式摘要' : 'Pattern Summary'}
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="weft-field w-full rounded-[var(--radius-control,10px)] p-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {zh ? '关键用户路径（每行一步）' : 'User Flow Steps (one per line)'}
            </label>
            <textarea
              rows={3}
              value={flowRaw}
              onChange={(e) => setFlowRaw(e.target.value)}
              placeholder={'Select billing cadence\nCompare plan tiers\nConfirm seat count'}
              className="weft-field w-full rounded-[var(--radius-control,10px)] p-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {zh ? '验收检查点（每行一条）' : 'Acceptance Checklist (one per line)'}
            </label>
            <textarea
              rows={2}
              value={acceptRaw}
              onChange={(e) => setAcceptRaw(e.target.value)}
              className="weft-field w-full rounded-[var(--radius-control,10px)] p-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {zh ? '六维标签（逗号分隔，自动双语归并）' : 'Scoped Tags (comma-separated)'}
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              className="weft-field h-8 w-full rounded-[var(--radius-control,10px)] px-2.5 font-mono text-[11px]"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {zh ? '取消' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              data-testid="pb-pattern-submit-btn"
              loading={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              {zh ? '保存模式卡' : 'Save Pattern Card'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
