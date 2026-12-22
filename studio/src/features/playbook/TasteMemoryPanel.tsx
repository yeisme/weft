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

  const { data: rulesRes } = useQuery({
    queryKey: playbookQueryKeys.taste,
    queryFn: ({ signal }) => listTasteRules(signal),
  })
  const { data: tasteMdRes } = useQuery({
    queryKey: playbookQueryKeys.tasteMd,
    queryFn: ({ signal }) => getTasteMD(signal),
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

  const rules = rulesRes?.items ?? []
  const markdown = tasteMdRes?.markdown ?? ''

  const handleCopy = async () => {
    if (!markdown) return
    await host.copyText(markdown).catch(() => {})
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="@container">
      <div data-testid="playbook-taste-panel" className="grid grid-cols-1 gap-4 @2xl:grid-cols-12">
        <div className="space-y-3 @2xl:col-span-7">
          <div className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--ink)]">{t('pb.newTaste')}</span>
              <Badge tone="neutral">
                <Lock className="h-2.5 w-2.5" />
                <span>{t('pb.privateBadge')}</span>
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-2 @md:grid-cols-3">
              <CustomSelect
                value={kind}
                onChange={(v) => setKind(v as 'prefer' | 'avoid' | 'craft')}
                variant="compact"
                options={[
                  { value: 'prefer', label: 'prefer' },
                  { value: 'avoid', label: 'avoid' },
                  { value: 'craft', label: 'craft' },
                ]}
              />
              <input
                type="text"
                data-testid="pb-taste-title-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={locale === 'zh-CN' ? '守则标题…' : 'Rule title…'}
                className="h-7 rounded-[6px] border border-[var(--line)] bg-[var(--bg-well)] px-2 text-xs text-[var(--ink)] outline-none sm:col-span-2"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                data-testid="pb-taste-text-input"
                value={ruleText}
                onChange={(e) => setRuleText(e.target.value)}
                placeholder={
                  locale === 'zh-CN'
                    ? '描述你在排版、配色、动效或组件上的明确审美要求…'
                    : 'State your concrete aesthetic preference or guardrail…'
                }
                className="h-8 min-w-0 flex-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-well)] px-2.5 text-xs text-[var(--ink)] outline-none"
              />
              <input
                type="text"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="h-8 w-24 rounded-[7px] border border-[var(--line)] bg-[var(--bg-well)] px-2 font-mono text-[11px] text-[var(--ink-2)] outline-none"
              />
              <Button
                size="sm"
                variant="primary"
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
            {rules.map((rule) => (
              <div
                key={rule.id}
                data-testid={`pb-taste-rule-${rule.id}`}
                className={`rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)] p-3 space-y-1.5 ${
                  rule.enabled ? '' : 'opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone={kindTone(rule.kind)}>{rule.kind}</Badge>
                    <span className="text-xs font-semibold text-[var(--ink)]">{rule.title}</span>
                    <span className="font-mono text-[10px] text-[var(--ink-3)]">{rule.scope}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleMut.mutate(rule)}
                      className="rounded-full border border-[var(--line)] bg-[var(--bg-well)] px-2 py-0.5 text-[10px] font-medium text-[var(--ink-2)] hover:text-[var(--ink)] cursor-pointer"
                    >
                      {rule.enabled ? 'ON' : 'OFF'}
                    </button>
                    <button
                      type="button"
                      aria-label="Delete taste rule"
                      onClick={() => deleteMut.mutate(rule.id)}
                      className="rounded p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <p className="text-xs leading-relaxed text-[var(--ink-2)]">{rule.rule_text}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="@2xl:col-span-5">
          <div className="sticky top-0 rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-3">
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
              className="max-h-[55vh] overflow-auto whitespace-pre-wrap rounded-[10px] border border-[var(--line)] bg-[var(--bg-well)] p-3 font-mono text-[11px] leading-relaxed text-[var(--ink)]"
            >
              {markdown}
            </pre>
          </div>
        </div>
      </div>
    </div>
  )
}
