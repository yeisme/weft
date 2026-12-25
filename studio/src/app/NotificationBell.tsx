import { useCallback, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Bell, CheckCircle2, Info, TriangleAlert } from 'lucide-react'
import { acpQueryKeys, listAcpAgents } from '../api/endpoints/acp'
import type { AgentActivityItem } from '../api/endpoints/agentActivity'
import { Popover } from '../components/ui/Popover'
import { Tooltip } from '../components/ui/Tooltip'
import { ActivityList, isNews, useAgentActivity, useMarkRead } from '../features/ai/layer/AgentActivity'
import '../features/ai/layer/agentLayer.css'
import { useI18n } from '../i18n'
import { useM20ShellAiT } from '../i18n/m20ShellAiCopy'
import { useUIStore, type ToastTone } from '../state/ui'

const ICON: Record<ToastTone, typeof Info> = { info: Info, success: CheckCircle2, warning: TriangleAlert, error: AlertCircle }
const COLOR: Record<ToastTone, string> = { info: 'text-[var(--ink-3)]', success: 'text-[var(--ok)]', warning: 'text-[var(--star)]', error: 'text-[var(--danger)]' }

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * What happened while nobody looked. Results of the Agents come from the service, so they are still here after a reload and
 * stay until they were opened; the messages of this page are listed below them.
 */
export function NotificationBell() {
  const zh = useI18n().locale === 'zh-CN'
  const t = useM20ShellAiT()
  const history = useUIStore((s) => s.toastHistory)
  const fresh = useUIStore((s) => s.unreadToastCount)
  const markToasts = useUIStore((s) => s.markToastHistoryRead)
  const clear = useUIStore((s) => s.clearToastHistory)
  const activity = useAgentActivity()
  const read = useMarkRead()
  const { data: agents } = useQuery({ queryKey: acpQueryKeys.agents, queryFn: ({ signal }) => listAcpAgents(signal), staleTime: 60_000, retry: false })
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const close = useCallback(() => setOpen(false), [])
  const when = (item: AgentActivityItem) => Date.parse(item.finished_at ?? item.created_at) || 0
  const news = (activity?.items ?? []).filter(isNews).sort((a, b) => Number(b.needs_you) - Number(a.needs_you) || when(b) - when(a))
  const count = news.length
  const label = count + fresh > 0 ? `${t('inboxButtonLabel')} · ${t('inboxUnreadCount', { count: count + fresh })}` : t('inboxButtonLabel')

  return (
    <>
      <Tooltip label={label} side="bottom" disabled={open}>
        <button ref={button} type="button" data-testid="toast-inbox-btn" aria-label={label} aria-haspopup="dialog" aria-expanded={open} className="weft-icon-btn"
          onClick={() => { setOpen(!open); if (!open) markToasts() }}>
          <Bell className="h-4 w-4 max-md:h-5 max-md:w-5" strokeWidth={1.75} />
          {count > 0 ? <b data-testid="bell-count" className="weft-count">{count > 9 ? '9+' : count}</b>
            : fresh > 0 && <span data-testid="toast-inbox-unread-dot" className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-[var(--signal)]" />}
        </button>
      </Tooltip>
      <Popover open={open} anchorRef={button} onClose={close} name="bell" label={t('inboxTitle')} width={352} testId="toast-inbox-popover" className="p-2 text-[13px] leading-5">
        {count === 0 && history.length === 0 && <p data-testid="toast-inbox-empty" className="px-3 py-6 text-center text-[var(--ink-3)]">{t('inboxEmpty')}</p>}
        {count > 0 && (
          <section data-testid="bell-news">
            <h3 className="flex min-h-8 items-center justify-between pr-1 pl-3 text-[12px] font-semibold text-[var(--ink-3)]">
              {zh ? 'Agent 的结果' : 'From your Agents'}
              <button type="button" className="weft-tool !h-7 !px-2 !text-[12px]" disabled={read.isPending} onClick={() => read.mutate({ all: true })}>{zh ? '都看过了' : 'All read'}</button>
            </h3>
            <ActivityList items={news.slice(0, 6)} agents={agents?.items ?? []} onOpened={(item) => { close(); if (item.session_id) useUIStore.getState().revealAiDrawer('thread') }} />
          </section>
        )}
        {history.length > 0 && (
          <section>
            <h3 className="flex min-h-8 items-center justify-between pr-1 pl-3 text-[12px] font-semibold text-[var(--ink-3)]">
              {zh ? '刚才' : 'Just now'}
              <button type="button" data-testid="toast-inbox-clear" className="weft-tool !h-7 !px-2 !text-[12px]" onClick={clear}>{zh ? '清空' : 'Clear'}</button>
            </h3>
            <ul className="max-h-64 overflow-y-auto">
              {history.map((item) => {
                const Icon = ICON[item.tone]
                return (
                  <li key={item.id} data-testid="toast-inbox-item" className="flex gap-2.5 px-3 py-1.5">
                    <Icon size={15} className={`mt-[3px] shrink-0 ${COLOR[item.tone]}`} />
                    <span className="min-w-0 flex-1 break-words text-[var(--ink)]">{item.title}{item.description && <em className="line-clamp-2 text-[12px] leading-[18px] text-[var(--ink-2)] not-italic">{item.description}</em>}</span>
                    <time className="shrink-0 text-[12px] text-[var(--ink-3)] tabular-nums">{clock(item.createdAt)}</time>
                  </li>
                )
              })}
            </ul>
          </section>
        )}
      </Popover>
    </>
  )
}
