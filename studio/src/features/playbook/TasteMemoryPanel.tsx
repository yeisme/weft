import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, Lock, Plus, Trash2 } from 'lucide-react'
import {
  createTasteRule,
  deleteTasteRule,
  getTasteMD,
  listTasteRules,
  playbookQueryKeys,
  updateTasteRule,
  type TasteRuleDTO,
} from '../../api/endpoints/playbook'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { Status } from './Desk'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { CustomSelect } from '../../components/ui/CustomSelect'
import { host } from '../../host'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

function kindTone(kind: string): BadgeTone {
  if (kind === 'avoid') return 'danger'
  if (kind === 'prefer') return 'ok'
  return 'signal'
}

export function TasteMemoryPanel() {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const rulesQuery = useQuery({
    queryKey: [...playbookQueryKeys.taste, locale],
    queryFn: ({ signal }) => listTasteRules(signal, locale),
  })
  const mdQuery = useQuery({
    queryKey: [...playbookQueryKeys.tasteMd, locale],
    queryFn: ({ signal }) => getTasteMD(signal, locale),
  })

  const [kind, setKind] = useState<'prefer' | 'avoid' | 'craft'>('prefer')
  const [title, setTitle] = useState('')
  const [ruleText, setRuleText] = useState('')
  const [scope, setScope] = useState('global')
  const [copied, setCopied] = useState(false)

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: playbookQueryKeys.taste })
    void qc.invalidateQueries({ queryKey: playbookQueryKeys.tasteMd })
  }

  const createMut = useMutation({
    mutationFn: () =>
      createTasteRule({
        kind,
        scope: scope.trim() || 'global',
        title: title.trim() || (locale === 'zh-CN' ? '品味守则' : 'Taste Rule'),
        rule_text: ruleText.trim(),
        private_only: true,
      }),
    onSuccess: () => {
      invalidate()
      setTitle('')
      setRuleText('')
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已新增品味记忆' : 'Taste Rule added' })
    },
  })

  const toggleMut = useMutation({
    mutationFn: (rule: TasteRuleDTO) => updateTasteRule(rule.id, { enabled: !rule.enabled }),
    onSuccess: invalidate,
  })

  const deleteMut = useMutation({
    mutationFn: (id: string) => deleteTasteRule(id),
    onSuccess: invalidate,
  })

  const text = useDeskCopy()
  const zh = locale === 'zh-CN'
  const kinds: Record<string, string> = zh
    ? { prefer: '偏好', avoid: '避免', craft: '制作规范' }
    : { prefer: 'Prefer', avoid: 'Avoid', craft: 'Craft' }
  const [draft, edit] = useState<TasteRuleDTO | null>(null)
  const update = useMutation({
    mutationFn: (rule: TasteRuleDTO) =>
      updateTasteRule(rule.id, {
        title: rule.title,
        rule_text: rule.rule_text,
        rationale: rule.rationale ?? '',
      }),
    onSuccess: () => {
      edit(null)
      invalidate()
    },
  })
  const rules = rulesQuery.data?.items ?? []
  const markdown = mdQuery.data?.markdown ?? ''

  const handleCopy = async () => {
    if (!markdown) return
    await host.copyText(markdown).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (rulesQuery.isError || mdQuery.isError)
    return (
      <Status
        retry={() => {
          void rulesQuery.refetch()
          void mdQuery.refetch()
        }}
      />
    )
  if (rulesQuery.isPending || mdQuery.isPending) return <Status />
  return (
    <div className="@container [&_button]:min-h-11 [&_button]:min-w-11 [&_input]:min-h-11">
      {(createMut.isError || toggleMut.isError || deleteMut.isError || update.isError) && (
        <p role="alert">{text('writeError')}</p>
      )}
      <div data-testid="playbook-taste-panel" className="grid grid-cols-1 gap-4 @2xl:grid-cols-12">
        <div className="space-y-3 @2xl:col-span-7">
          <div className="at-card at-bound p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)]">{t('pb.newTaste')}</span>
              <Badge tone="neutral">
                <Lock className="h-2.5 w-2.5" />
                <span>{t('pb.privateBadge')}</span>
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-2 @md:grid-cols-3">
              <CustomSelect
                ariaLabel={text('category')}
                value={kind}
                onChange={(v) => setKind(v as 'prefer' | 'avoid' | 'craft')}
                variant="compact"
                options={[
                  { value: 'prefer', label: kinds.prefer },
                  { value: 'avoid', label: kinds.avoid },
                  { value: 'craft', label: kinds.craft },
                ]}
              />
              <input
                type="text"
                data-testid="pb-taste-title-input"
                aria-label={text('title')}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={locale === 'zh-CN' ? '守则标题…' : 'Rule title…'}
                className="h-7 weft-field rounded-[var(--radius-control-sm)] px-2 text-xs @md:col-span-2"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="pb-taste-text-input"
                aria-label={zh ? '守则内容' : 'Rule text'}
                value={ruleText}
                onChange={(e) => setRuleText(e.target.value)}
                placeholder={
                  locale === 'zh-CN'
                    ? '描述你在排版、配色、动效或组件上的明确审美要求…'
                    : 'State your concrete aesthetic preference or guardrail…'
                }
                className="h-8 min-w-0 flex-1 weft-field rounded-[var(--radius-control-sm)] px-2.5 text-xs"
              />
              <input
                type="text"
                aria-label={zh ? '适用范围' : 'Scope'}
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="h-8 w-24 weft-field rounded-[var(--radius-control-sm)] px-2 font-mono text-[11px] text-[var(--ink-2)]"
              />
              <Button
                size="sm"
                variant="primary"
                aria-label={t('pb.newTaste')}
                data-testid="pb-taste-add-btn"
                disabled={!ruleText.trim()}
                loading={createMut.isPending}
                onClick={() => createMut.mutate()}
              >
                <Plus className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            {!rules.length && (
              <p>{zh ? '在上方添加偏好或设计规范。' : 'Add preferences or design standards above.'}</p>
            )}
            {rules.map((rule) => (
              <div
                key={rule.id}
                data-testid={`pb-taste-rule-${rule.id}`}
                className={`at-card at-card-sm p-3 space-y-1.5 ${rule.enabled ? '' : 'opacity-60'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={kindTone(rule.kind)}>{kinds[rule.kind] ?? rule.kind}</Badge>
                    <span className="text-xs font-semibold text-[var(--ink)]">{rule.title}</span>
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">{rule.scope}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={(zh ? '启用' : 'Enable') + ' ' + rule.title}
                      aria-pressed={rule.enabled}
                      onClick={() => toggleMut.mutate(rule)}
                      className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {rule.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      disabled={!!draft}
                      aria-label={text('remove') + ' ' + rule.title}
                      onClick={() => deleteMut.mutate(rule.id)}
                      className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                {draft?.id === rule.id ? (
                  <div className="space-y-2">
                    <input
                      className="weft-field w-full px-2"
                      aria-label={text('title')}
                      value={draft.title}
                      onChange={(e) => edit({ ...draft, title: e.currentTarget.value })}
                    />
                    <textarea
                      className="weft-field w-full p-2"
                      aria-label={zh ? '守则内容' : 'Rule text'}
                      value={draft.rule_text}
                      onChange={(e) => edit({ ...draft, rule_text: e.currentTarget.value })}
                    />
                    <textarea
                      className="weft-field w-full p-2"
                      aria-label={zh ? '原因' : 'Reason'}
                      value={draft.rationale ?? ''}
                      onChange={(e) => edit({ ...draft, rationale: e.currentTarget.value })}
                    />
                    <Button
                      disabled={!draft.title.trim() || !draft.rule_text.trim() || update.isPending}
                      onClick={() => update.mutate(draft)}
                    >
                      {text('save')}
                    </Button>
                    <Button onClick={() => edit(null)}>{text('cancel')}</Button>
                  </div>
                ) : (
                  <>
                    <p className="text-xs leading-relaxed text-[var(--ink-2)]">{rule.rule_text}</p>
                    {rule.rationale && <p className="at-caption">{rule.rationale}</p>}
                    <Button variant="ghost" disabled={!!draft} onClick={() => edit(rule)}>
                      {text('edit')}
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="@2xl:col-span-5">
          <div className="sticky top-0 at-card at-bound p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-[var(--ink-3)]" />
                <span className="text-xs font-semibold text-[var(--ink)]">{t('pb.tasteMdTitle')}</span>
              </div>
              <Button size="xs" variant="secondary" onClick={handleCopy}>
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                <span>{copied ? t('proto.copied') : t('pb.copyTasteMd')}</span>
              </Button>
            </div>
            <pre
              data-testid="pb-taste-md-preview"
              className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-[var(--radius-control)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
            >
              {markdown}
            </pre>
          </div>
        </div>
      </div>
    </div>
  )
}
