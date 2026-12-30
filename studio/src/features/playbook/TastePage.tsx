import {openReviews} from '../../api/endpoints/eval'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { deleteTasteRule, getTasteMD, playbookQueryKeys, updateTasteRule, type TasteRuleDTO } from '../../api/endpoints/playbook'
import { TasteIcon } from '../../components/icons/places'
import { Part, Sheet } from '../../components/page/Part'
import { Question } from '../../components/page/Question'
import { AsyncState } from '../../components/ui/AsyncState'
import { ContextMenu, useContextMenu } from '../../components/ui/ContextMenu'
import { EmptyState } from '../../components/ui/EmptyState'
import { PageFrame } from '../../components/ui/PageFrame'
import { Switch } from '../../components/ui/Switch'
import { useI18nStore } from '../../i18n'
import { useDeskCopy } from '../../i18n/playbookDeskCopy'
import { useUIStore } from '../../state/ui'
import { PlaybookBar } from './CardParts'
import { useTasteRules } from './playbookPlaces'
import { RuleModal } from './RuleModal'
import { useCopyText } from './SheetActions'
import { TASTE_KINDS } from './tasteKinds'
import './readingDesk.css'

/** What somebody likes, avoids and always does. The rules that are on make up TASTE.md, which the assistant reads first. */
export function TastePage() {
  const t = useDeskCopy()
  const locale = useI18nStore((s) => s.locale)
  const zh = locale === 'zh-CN'
  const readOnly = useUIStore((s) => s.daemonReadonly)
  const qc = useQueryClient()
  const copy = useCopyText()
  const menu = useContextMenu<TasteRuleDTO>()
  const [writing, setWriting] = useState<TasteRuleDTO | 'new' | null>(null)
  const [deleting, setDeleting] = useState<TasteRuleDTO | null>(null)
  const rulesQuery = useTasteRules()
  const file = useQuery({ queryKey: [...playbookQueryKeys.tasteMd, locale], queryFn: ({ signal }) => getTasteMD(signal, locale) })
  const rules = rulesQuery.data?.items ?? []
  const markdown = file.data?.markdown ?? ''
  const refresh = () => { void qc.invalidateQueries({ queryKey: playbookQueryKeys.taste }); void qc.invalidateQueries({ queryKey: playbookQueryKeys.tasteMd }) }
  const change = useMutation({
    mutationFn: async ({ rule, enabled }: { rule: TasteRuleDTO; enabled?: boolean }) => { if (enabled === undefined) await deleteTasteRule(rule.id); else await updateTasteRule(rule.id, { enabled }) },
    onSuccess: refresh,
    onError: () => useUIStore.getState().pushToast({ tone: 'error', title: t('writeError') }),
  })
  const make = { label: t('newRule'), onClick: () => setWriting('new'), testId: 'pb-taste-add-btn' }
  const chosen = menu.menu.data

  return (
    <PageFrame testId="playbook-page" title={t('taste')} count={rules.length} main={readOnly ? undefined : make}
      toolbar={<PlaybookBar><p className="weft-page-about">{t('tasteAbout')}</p></PlaybookBar>}
      actions={markdown && <button type="button" className="weft-tool" aria-label={t('copyFile')} onClick={() => void copy(markdown)}><Copy size={16} strokeWidth={1.8} /><span>{t('copyFile')}</span></button>}>
      <AsyncState isLoading={rulesQuery.isPending} error={rulesQuery.isError ? rulesQuery.error : undefined} onRetry={() => void rulesQuery.refetch()}>
        {!rules.length ? (
          <EmptyState testId="pb-taste-empty" variant="region" icon={<TasteIcon size={30} />} title={t('noRules')} body={t('tasteAbout')} action={readOnly ? undefined : { label: make.label, onClick: make.onClick }} />
        ) : (
          <Sheet narrow testId="playbook-taste-panel">
            {TASTE_KINDS.map((kind) => {
              const mine = rules.filter((rule) => rule.kind === kind.id)
              return mine.length > 0 && (
                <Part key={kind.id} name={zh ? kind.zh : kind.en} count={mine.length} note={zh ? kind.noteZh : kind.noteEn}>
                  {mine.map((rule) => (
                    <div key={rule.id} className="weft-line pb-rule" data-tall="" data-off={rule.enabled ? undefined : ''} data-testid={`pb-taste-rule-${rule.id}`} onContextMenu={readOnly ? undefined : (e) => menu.openMenu(e, rule)}>
                      <div className="weft-line-words">
                        <b> {rule.title}{rule.evidence_refs?.[0]?.startsWith('ev_')&&<button className="weft-tool" onClick={()=>openReviews(rule.evidence_refs[0])}>{zh?'来自审批反馈':'Review feedback'}</button>}{rule.scope !== 'global' && <em>{rule.scope}</em>}</b>
                        <p data-wrap="">{rule.rule_text}</p>
                        {rule.rationale && <small data-wrap="">{rule.rationale}</small>}
                      </div>
                      {!readOnly && (
                        <>
                          <span className="weft-line-acts"><button type="button" className="weft-icon-btn" data-size="sm" aria-haspopup="menu" aria-label={`${t('more')} · ${rule.title}`} data-testid={`pb-rule-more-${rule.id}`}
                            onClick={(e) => { const box = e.currentTarget.getBoundingClientRect(); menu.openAt(box.right - 208, box.bottom + 5, rule) }}><Ellipsis size={17} /></button></span>
                          <Switch ariaLabel={rule.title} dataTestId={`pb-taste-toggle-${rule.id}`} checked={rule.enabled} onCheckedChange={(enabled) => change.mutate({ rule, enabled })} />
                        </>
                      )}
                    </div>
                  ))}
                </Part>
              )
            })}
            {markdown && <Part name="TASTE.md" note={t('fileAbout')}><pre className="pb-file" data-testid="pb-taste-md-preview">{markdown.trim()}</pre></Part>}
          </Sheet>
        )}
      </AsyncState>
      <ContextMenu open={menu.menu.open} x={menu.menu.x} y={menu.menu.y} onClose={menu.closeMenu} ariaLabel={chosen?.title} testId="pb-rule-menu" items={chosen ? [
        { id: 'edit', label: t('edit'), icon: <Pencil size={16} />, onSelect: () => setWriting(chosen) },
        { id: 'line', divider: true },
        { id: 'delete', label: t('remove'), icon: <Trash2 size={16} />, danger: true, onSelect: () => setDeleting(chosen) },
      ] : []} />
      {writing && <RuleModal rule={writing === 'new' ? undefined : writing} onClose={() => setWriting(null)} onSaved={() => { setWriting(null); refresh() }} />}
      {deleting && <Question testId="pb-rule-delete" title={zh ? `删除「${deleting.title}」？` : `Delete “${deleting.title}”?`} body={t('ruleGone')} yes={t('remove')} onNo={() => setDeleting(null)} onYes={() => { change.mutate({ rule: deleting }); setDeleting(null) }} />}
    </PageFrame>
  )
}
