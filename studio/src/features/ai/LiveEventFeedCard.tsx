import { useEffect, useState } from 'react'
import { subscribeAgentSSE, subscribeEveryEvent } from '../../api/sse'
import { sayChange } from '../../components/ui/changeWords'
import { useI18n, type TranslationKey } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { languageWords, sayRunSummary, type WorkNames } from './ruleWords'
import { took } from './runWords'
import './agentPages.css'

/** What came over the stream, kept as it came so that it reads right in either language. */
interface LiveFeedEntry {
  id: number
  topic: string
  clock: string
  agent?: string
  rule?: { id?: string; name?: string }
  locale?: string
  text?: string
  unavailable?: boolean
  ms?: number
}

const MAX_FEED_ENTRIES = 15
const VAULT_TOPICS = new Set(['vault.asset', 'vault.collection', 'creator.tags', 'creator.project', 'creator.change'])
const TOPIC_WORDS: Record<string, TranslationKey> = {
  'vault.asset': 'rules.eventVaultAsset',
  'vault.collection': 'rules.eventVaultCollection',
  'creator.tags': 'rules.eventCreatorTags',
  'creator.project': 'rules.eventCreatorProject',
  'creator.change': 'rules.eventCreatorChange',
  'engine.run': 'rules.eventEngineRun',
  'agent.status': 'rules.eventAgentStatus',
  'translation.updated': 'rules.eventTranslation',
}

function formatClock(date: Date): string {
  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':')
}

function summarizeRawPayload(raw: string): Pick<LiveFeedEntry, 'text' | 'ms'> {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const data = parsed.data && typeof parsed.data === 'object' ? (parsed.data as Record<string, unknown>) : parsed
    const text = [data.summary, data.rule_name, data.title, data.action].find((value): value is string => typeof value === 'string' && value !== '')
    return { text, ms: typeof data.duration_ms === 'number' ? data.duration_ms : undefined }
  } catch {
    return {}
  }
}

let feedSeq = 0

/** What happens while the page is open. Nothing of it is kept. */
export function LiveEventFeedCard({ names, ruleName }: { names?: WorkNames; ruleName?: (id?: string, name?: string) => string | undefined }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const connected = useUIStore((s) => s.sseConnected)
  const [entries, setEntries] = useState<LiveFeedEntry[]>([])

  useEffect(() => {
    const push = (topic: string, about: Omit<LiveFeedEntry, 'id' | 'topic' | 'clock'>) =>
      setEntries((prev) => [{ id: ++feedSeq, topic, clock: formatClock(new Date()), ...about }, ...prev].slice(0, MAX_FEED_ENTRIES))
    const offLive = subscribeAgentSSE((evt) => {
      if (evt.type === 'engine.run') push('engine.run', { rule: { id: evt.payload.rule_id, name: evt.payload.rule_name }, text: evt.payload.summary })
      else if (evt.type === 'agent.status') push('agent.status', { agent: evt.payload.agent_slug, text: evt.payload.message, unavailable: !evt.payload.message && Boolean(evt.payload.error) })
      else if (evt.type === 'translation.updated') push('translation.updated', { locale: evt.payload.locale })
    })
    const offVault = subscribeEveryEvent((topic, raw) => {
      if (VAULT_TOPICS.has(topic)) push(topic, summarizeRawPayload(raw))
    })
    return () => {
      offLive()
      offVault()
    }
  }, [])

  const about = (entry: LiveFeedEntry) => [
    entry.rule && (ruleName?.(entry.rule.id, entry.rule.name) ?? entry.rule.name),
    entry.agent && (names?.agent(entry.agent) ?? entry.agent),
    entry.locale && languageWords(entry.locale, zh),
    entry.text && (entry.topic === 'engine.run' && names ? sayRunSummary(entry.text, zh, names) : sayChange(entry.text, zh)),
    entry.unavailable && t('agentMgr.statusUnavailable'),
    entry.ms !== undefined && took(entry.ms, zh),
  ].filter(Boolean).join(' · ')

  return (
    <div data-testid="live-event-feed-card">
      <div className="weft-minor-head">
        <h3>{zh ? '正在发生' : 'Right now'}</h3>
        <span>
          <i className={`weft-dot ${connected ? 'bg-[var(--ok)]' : ''}`} aria-hidden="true" />
          {connected ? (zh ? '在听' : 'Listening') : zh ? '没连上' : 'Not connected'}
        </span>
        {entries.length > 0 && <button type="button" className="weft-tool" onClick={() => setEntries([])}>{t('common.clear')}</button>}
      </div>
      {!entries.length
        ? <p className="weft-part-none">{zh ? '还没有动静。素材或标签有变化、规则跑起来时，会出现在这里。' : 'Nothing yet. Changes to your library and runs of rules show up here.'}</p>
        : entries.map((entry) => {
          const words = about(entry)
          return (
            <div key={entry.id} className="weft-line" data-still="" data-testid="live-event-feed-row">
              <div className="weft-line-words"><b>{t(TOPIC_WORDS[entry.topic] ?? 'rules.eventEngineRun')}{words && <em>{words}</em>}</b></div>
              <div className="weft-line-facts"><span>{entry.clock}</span></div>
            </div>
          )
        })}
    </div>
  )
}
