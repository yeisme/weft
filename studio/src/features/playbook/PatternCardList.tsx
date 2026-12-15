import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, CheckSquare, Copy, Layers, Plus, Star, Trash2 } from 'lucide-react'
import {
  createPatternCard,
  deletePatternCard,
  type PatternCardDTO,
} from '../../api/endpoints/playbook'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { Modal } from '../../components/ui/Modal'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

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
        title: title.trim() || (locale === 'zh-CN' ? '未命名功能模式卡' : 'Untitled Pattern Card'),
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
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已沉淀功能模式卡' : 'Pattern Card saved' })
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
        <Button size="xs" variant="primary" data-testid="pb-new-pattern-btn" onClick={() => setCreateOpen(true)}>
          <Plus className="h-3 w-3" />
          <span>{t('pb.newPattern')}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-5 w-5" />}
          title={locale === 'zh-CN' ? '暂无匹配的功能模式卡' : 'No matching pattern cards'}
          action={{ label: t('pb.newPattern'), onClick: () => setCreateOpen(true) }}
        />
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {items.map((card) => (
            <div
              key={card.id}
              data-testid={`pb-pattern-card-${card.slug}`}
              className="group flex flex-col justify-between rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-3"
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">{card.title}</h3>
                    {card.summary && (
                      <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-2)]">{card.summary}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {card.rating > 0 && (
                      <Badge tone="star">
                        <Star className="h-2.5 w-2.5 fill-current" />
                        <span>{card.rating}</span>
                      </Badge>
                    )}
                    <button
                      type="button"
                      aria-label="Delete pattern card"
                      onClick={() => deleteMut.mutate(card.id)}
                      className="rounded p-1 text-[var(--ink-3)] opacity-0 transition-opacity hover:text-[var(--danger)] group-hover:opacity-100 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {(card.user_flow ?? []).length > 0 && (
                  <ol className="space-y-1 rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-2.5 text-[11px] text-[var(--ink-2)]">
                    {card.user_flow.slice(0, 4).map((step, i) => (
                      <li key={i} className="flex items-start gap-1.5">
                        <span className="font-mono text-[10px] text-[var(--signal)]">{i + 1}.</span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                )}

                <div className="flex flex-wrap items-center gap-1">
                  {Object.keys(card.states_matrix ?? {}).map((st) => (
                    <Badge key={st} tone="neutral">
                      {st}
                    </Badge>
                  ))}
                  {(card.acceptance ?? []).length > 0 && (
                    <Badge tone="ok">
                      <CheckSquare className="h-2.5 w-2.5" />
                      <span>{card.acceptance.length} checks</span>
                    </Badge>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  {(card.tags ?? []).slice(0, 4).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => onSelectTag(tag)}
                      className="rounded-full border border-[var(--signal-border)] bg-[var(--signal-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--signal)] hover:opacity-85 cursor-pointer"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
                <Button size="xs" variant="secondary" onClick={() => handleCopy(card)}>
                  {copiedId === card.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedId === card.id ? t('proto.copied') : t('pb.copyAsPrd')}</span>
                </Button>
              </div>
            </div>
          ))}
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
              placeholder={locale === 'zh-CN' ? '例如：双轨切换定价矩阵' : 'e.g. Dual-Cycle Pricing Matrix'}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '核心模式摘要' : 'Pattern Summary'}
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '关键用户路径（每行一步）' : 'User Flow Steps (one per line)'}
            </label>
            <textarea
              rows={3}
              value={flowRaw}
              onChange={(e) => setFlowRaw(e.target.value)}
              placeholder={'Select billing cadence\nCompare plan tiers\nConfirm seat count'}
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '验收检查点（每行一条）' : 'Acceptance Checklist (one per line)'}
            </label>
            <textarea
              rows={2}
              value={acceptRaw}
              onChange={(e) => setAcceptRaw(e.target.value)}
              className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-2 text-xs text-[var(--ink)] outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--ink-2)]">
              {locale === 'zh-CN' ? '六维标签（逗号分隔，自动双语归并）' : 'Scoped Tags (comma-separated)'}
            </label>
            <input
              type="text"
              value={tagsRaw}
              onChange={(e) => setTagsRaw(e.target.value)}
              className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2.5 font-mono text-[11px] text-[var(--ink)] outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              {locale === 'zh-CN' ? '取消' : 'Cancel'}
            </Button>
            <Button
              variant="primary"
              data-testid="pb-pattern-submit-btn"
              loading={createMut.isPending}
              onClick={() => createMut.mutate()}
            >
              {locale === 'zh-CN' ? '保存模式卡' : 'Save Pattern Card'}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
