import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Inbox, Sparkles, X } from 'lucide-react'
import {
  approveDistillInbox,
  dismissDistillInbox,
  triggerDistill,
  type DistillInboxItemDTO,
} from '../../api/endpoints/playbook'
import { Badge } from '../../components/ui/Badge'
import { Button } from '../../components/ui/Button'
import { EmptyState } from '../../components/ui/EmptyState'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { useUIStore } from '../../state/ui'

export function DistillInboxPanel({ items }: { items: DistillInboxItemDTO[] }) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const pushToast = useUIStore((s) => s.pushToast)
  const qc = useQueryClient()

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['playbook-inbox'] })
    void qc.invalidateQueries({ queryKey: ['playbook-patterns'] })
    void qc.invalidateQueries({ queryKey: ['playbook-prompts'] })
    void qc.invalidateQueries({ queryKey: ['playbook-taste'] })
    void qc.invalidateQueries({ queryKey: ['playbook-taste-md'] })
  }

  const distillMut = useMutation({
    mutationFn: () => triggerDistill({ locale }),
    onSuccess: (res) => {
      invalidateAll()
      pushToast({ tone: 'success', title: t('proto.distilledToast', { count: res.total }) })
    },
  })

  const approveMut = useMutation({
    mutationFn: (id: string) => approveDistillInbox(id),
    onSuccess: () => {
      invalidateAll()
      pushToast({ tone: 'success', title: locale === 'zh-CN' ? '已批准并收编入沉淀库' : 'Approved and committed' })
    },
  })

  const dismissMut = useMutation({
    mutationFn: (id: string) => dismissDistillInbox(id),
    onSuccess: invalidateAll,
  })

  return (
    <div data-testid="playbook-inbox-panel" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-[var(--ink-2)]">
          {locale === 'zh-CN'
            ? 'Approve-Before-Apply：所有自动提炼提案都先进入此处，经设计师审核后再写入正式资产库。'
            : 'Approve-Before-Apply: distilled proposals queue here before committing into your Playbook.'}
        </span>
        <Button
          size="xs"
          variant="primary"
          data-testid="pb-distill-now-btn"
          loading={distillMut.isPending}
          onClick={() => distillMut.mutate()}
        >
          <Sparkles className="h-3 w-3" />
          <span>{t('pb.distillNow')}</span>
        </Button>
      </div>

      {items.length === 0 ? (
        <EmptyState
          testId="pb-inbox-empty"
          icon={<Inbox className="h-5 w-5" />}
          title={t('pb.emptyInbox')}
          action={{ label: t('pb.distillNow'), onClick: () => distillMut.mutate() }}
        />
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              data-testid={`pb-inbox-item-${item.id}`}
              className="rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)] p-4 space-y-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <Badge tone="signal">{item.proposal_kind}</Badge>
                    <Badge tone="neutral">{item.trigger_source}</Badge>
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--ink)]">{item.title}</h3>
                  {item.summary && (
                    <p className="text-xs leading-relaxed text-[var(--ink-2)]">{item.summary}</p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="primary"
                    data-testid={`pb-inbox-approve-${item.id}`}
                    loading={approveMut.isPending}
                    onClick={() => approveMut.mutate(item.id)}
                  >
                    <Check className="h-3 w-3" />
                    <span>{t('pb.approve')}</span>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    data-testid={`pb-inbox-dismiss-${item.id}`}
                    loading={dismissMut.isPending}
                    onClick={() => dismissMut.mutate(item.id)}
                  >
                    <X className="h-3 w-3" />
                    <span>{t('pb.dismiss')}</span>
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
