import { useEffect, useState } from 'react'
import { Activity, Trash2 } from 'lucide-react'
import { subscribeAgentSSE } from '../../api/sse'
import { Badge, type BadgeTone } from '../../components/ui/Badge'
import { useI18n, type TranslatorFn } from '../../i18n'
import { useUIStore } from '../../state/ui'

interface LiveFeedEntry {
  id: string
  topic: string
  summary: string
  timestamp: string
}

const MAX_FEED_ENTRIES = 15
const VAULT_TOPICS = [
  'vault.asset',
  'vault.collection',
  'creator.tags',
  'creator.project',
  'creator.change',
] as const

function formatClock(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function formatTopicBadge(topic: string, t: TranslatorFn): { label: string; tone: BadgeTone } {
  switch (topic) {
    case 'vault.asset':
      return { label: t('rules.eventVaultAsset'), tone: 'signal' }
    case 'vault.collection':
      return { label: t('rules.eventVaultCollection'), tone: 'neutral' }
    case 'creator.tags':
      return { label: t('rules.eventCreatorTags'), tone: 'star' }
    case 'creator.project':
      return { label: t('rules.eventCreatorProject'), tone: 'ok' }
    case 'creator.change':
      return { label: t('rules.eventCreatorChange'), tone: 'neutral' }
    case 'engine.run':
      return { label: t('rules.eventEngineRun'), tone: 'ok' }
    case 'agent.status':
      return { label: t('rules.eventAgentStatus'), tone: 'signal' }
    case 'translation.updated':
      return { label: t('rules.eventTranslation'), tone: 'neutral' }
    default:
      return { label: t('rules.eventEngineRun'), tone: 'neutral' }
  }
}

function summarizeRawPayload(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const data =
      parsed.data && typeof parsed.data === 'object'
        ? (parsed.data as Record<string, unknown>)
        : parsed
    const parts: string[] = []
    if (typeof data.summary === 'string' && data.summary) parts.push(data.summary)
    else if (typeof data.rule_name === 'string' && data.rule_name) parts.push(data.rule_name)
    else if (typeof data.title === 'string' && data.title) parts.push(data.title)
    else if (typeof data.action === 'string' && data.action) parts.push(data.action)
    if (typeof data.duration_ms === 'number') parts.push(`${data.duration_ms}ms`)
    return parts.join(' · ')
  } catch {
    return ''
  }
}

let feedSeq = 0

export function LiveEventFeedCard() {
  const { t } = useI18n()
  const sseConnected = useUIStore((s) => s.sseConnected)
  const [entries, setEntries] = useState<LiveFeedEntry[]>([])

  useEffect(() => {
    const pushEntry = (topic: string, summary: string) => {
      const item: LiveFeedEntry = {
        id: `evt-${Date.now()}-${++feedSeq}`,
        topic,
        summary,
        timestamp: formatClock(new Date()),
      }
      setEntries((prev) => [item, ...prev].slice(0, MAX_FEED_ENTRIES))
    }

    const offLive = subscribeAgentSSE((evt) => {
      if (evt.type === 'engine.run') {
        const parts = [evt.payload.rule_name, evt.payload.summary].filter(Boolean)
        pushEntry('engine.run', parts.join(' · '))
      } else if (evt.type === 'agent.status') {
        const parts = [
          evt.payload.agent_slug,
          evt.payload.message || (evt.payload.error ? t('agentMgr.statusUnavailable') : undefined),
        ].filter(Boolean)
        pushEntry('agent.status', parts.join(' · '))
      } else if (evt.type === 'translation.updated') {
        const localeLabel = evt.payload.locale ? `(${evt.payload.locale})` : ''
        pushEntry('translation.updated', localeLabel)
      }
    })

    if (typeof EventSource === 'undefined') {
      return offLive
    }

    const es = new EventSource('/api/v1/events')
    const listeners: Array<{ type: string; handler: EventListener }> = []

    for (const topic of VAULT_TOPICS) {
      const handler: EventListener = (rawEvt) => {
        const msg = rawEvt as MessageEvent<string>
        pushEntry(topic, summarizeRawPayload(msg.data ?? ''))
      }
      es.addEventListener(topic, handler)
      listeners.push({ type: topic, handler })
    }

    return () => {
      offLive()
      for (const l of listeners) {
        es.removeEventListener(l.type, l.handler)
      }
      es.close()
    }
  }, [t])

  return (
    <div
      data-testid="live-event-feed-card"
      className="flex flex-col rounded-[14px] border border-[var(--line)] bg-[var(--bg-surface)]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Activity className="h-3.5 w-3.5 text-[var(--ink-2)]" />
          <span className="text-xs font-semibold text-[var(--ink)]">
            {t('rules.liveFeedTitle')}
          </span>
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--bg-canvas)] px-2 py-0.5 text-[10px] text-[var(--ink-2)]">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                sseConnected ? 'bg-[var(--ok)] animate-pulse' : 'bg-[var(--ink-3)]/50'
              }`}
            />
            <span>{sseConnected ? t('rules.liveListening') : t('rules.liveIdle')}</span>
          </span>
        </div>
        {entries.length > 0 && (
          <button
            type="button"
            aria-label={t('common.clear')}
            title={t('common.clear')}
            onClick={() => setEntries([])}
            className="rounded-[6px] p-1 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>

      {entries.length === 0 ? (
        <div className="p-4 text-[11px] leading-relaxed text-[var(--ink-3)]">
          {t('rules.liveEmpty')}
        </div>
      ) : (
        <div className="max-h-72 divide-y divide-[var(--line)] overflow-y-auto">
          {entries.map((entry) => {
            const badge = formatTopicBadge(entry.topic, t)
            return (
              <div
                key={entry.id}
                data-testid="live-event-feed-row"
                className="flex items-center justify-between gap-2.5 px-4 py-2 text-[11px]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Badge tone={badge.tone}>{badge.label}</Badge>
                  {entry.summary && (
                    <span className="truncate text-[var(--ink-2)]">{entry.summary}</span>
                  )}
                </div>
                <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--ink-3)]">
                  {entry.timestamp}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
