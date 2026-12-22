import { useState } from 'react'
import { Check, ChevronDown, CornerDownLeft, Folder, Layers, ListChecks } from 'lucide-react'
import { useI18n } from '../../i18n'
import { modKeyLabel } from '../../app/platform'
import { renderEntityFallbackIcon } from './AgentMentionResults'
import { entityKey, type ComposerMentionOption, type ComposerMentionTab } from './agentEntities'

export const mentionTabs = ['all', 'asset', 'project', 'task', 'topic', 'module', 'folder', 'prototype', 'tag'] as const

export function useMentionLabels(): Record<ComposerMentionTab, string> {
  const { t, locale } = useI18n()
  return {
    all: t('agentBar.mentionTabAll'), asset: t('agentBar.mentionTabAsset'),
    project: t('agentBar.mentionTabProject'), task: t('agentBar.mentionTabTask'),
    topic: t('agentBar.mentionTabTopic'), module: t('agentBar.mentionTabModule'),
    folder: locale === 'zh-CN' ? '文件夹' : 'Folders',
    prototype: locale === 'zh-CN' ? '原型' : 'Prototypes', tag: t('agentBar.mentionTabTag'),
  }
}

function OptionAvatar({ item }: { item: ComposerMentionOption }) {
  const [failed, setFailed] = useState(false)
  if (item.thumbUrl && !failed && item.mediaKind === 'image' && !item.entityType) {
    return <img src={item.thumbUrl} alt="" loading="lazy" onError={() => setFailed(true)} className="size-7 shrink-0 rounded-[6px] object-cover" />
  }
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-[7px] bg-[var(--bg-well)] text-[var(--ink-2)]">
      {item.entityType === 'folder' ? <Folder size={15} /> : item.entityType === 'prototype' ? <Layers size={15} /> : renderEntityFallbackIcon(item)}
    </span>
  )
}

function Match({ text, query }: { text: string; query: string }) {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1
  if (at < 0) return text
  return <>{text.slice(0, at)}<mark className="bg-transparent font-semibold text-[var(--signal)]">{text.slice(at, at + query.length)}</mark>{text.slice(at + query.length)}</>
}

type Props = {
  id: string
  query: string
  activeTab: ComposerMentionTab
  changeTab: (tab: ComposerMentionTab) => void
  items: ComposerMentionOption[]
  loading: boolean
  error: boolean
  retry: () => void
  activeIndex: number
  hover: (index: number) => void
  choose: (item: ComposerMentionOption) => void
  batch: ComposerMentionOption[] | null
  toggleBatch: () => void
  commit: () => void
}

export function ComposerMentionList({
  id, query, activeTab, changeTab, items, loading, error, retry, activeIndex, hover, choose, batch, toggleBatch, commit,
}: Props) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const labels = useMentionLabels()
  const [showAll, setShowAll] = useState(false)
  const expanded = showAll || mentionTabs.indexOf(activeTab) >= 4
  const [limit, setLimit] = useState(36)
  const selected = new Set(batch?.map(entityKey))
  const tab = (key: ComposerMentionTab) => (
    <button key={key} type="button" aria-pressed={activeTab === key} data-testid={`mention-filter-${key}`}
      className="weft-mention-filter" onClick={() => changeTab(key)}>{labels[key]}</button>
  )

  return (
    <>
      <div role="group" aria-label={t('agentBar.mentionTitle')} className="weft-mention-filters">
        {mentionTabs.slice(0, 4).map(tab)}
        <button type="button" className="weft-mention-filter" aria-expanded={expanded} data-testid="mention-filter-more"
          onClick={() => {
            if (expanded && mentionTabs.indexOf(activeTab) >= 4) changeTab('all')
            setShowAll(!expanded)
          }}>
          {zh ? '更多' : 'More'}<ChevronDown size={12} className={expanded ? 'rotate-180' : ''} />
        </button>
        {expanded && mentionTabs.slice(4).map(tab)}
      </div>
      {error && (
        <div data-testid="agent-mention-query-error" role="status" className="flex items-center gap-2 p-2 text-[11px] text-[var(--danger)]">
          <span className="min-w-0 flex-1">{t('ai.dataUnavailable')}</span>
          <button type="button" className="cursor-pointer underline" onClick={retry}>{t('ai.retryData')}</button>
        </div>
      )}
      <div key={activeTab + query} role="listbox" id={id} aria-label={t('agentBar.mentionTitle')} aria-multiselectable={Boolean(batch)}
        aria-busy={loading} className="weft-mention-options"
        onScroll={(e) => {
          const el = e.currentTarget
          if (el.scrollHeight - el.scrollTop - el.clientHeight < 60 && limit < items.length) setLimit(limit + 36)
        }}>
        {items.slice(0, Math.max(limit, activeIndex + 1)).map((item, index) => {
          const active = index === activeIndex
          const picked = selected.has(entityKey(item))
          const type = item.entityType === 'folder' && item.status === 'smart'
            ? (zh ? '智能文件夹' : 'Smart folder') : labels[item.entityType ?? item.kind]
          return (
            <button key={entityKey(item)} type="button" tabIndex={-1} role="option" id={`${id}-${index}`}
              aria-selected={batch ? picked : active} aria-posinset={index + 1} aria-setsize={items.length}
              data-testid={`agent-mention-option-${item.entityType ?? item.kind}-${item.id}`}
              data-active={active} onMouseMove={() => { if (!active) hover(index) }} onClick={() => choose(item)}
              title={item.title} className="weft-mention-option">
              <OptionAvatar item={item} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-[var(--ink)]"><Match text={item.title} query={query} /></span>
                <span className={`block truncate text-[11px] ${active ? 'text-[var(--ink-2)]' : 'text-[var(--ink-3)]'}`}>
                  {type}{item.subtitle && item.subtitle !== type && <> · {item.subtitle}</>}
                </span>
              </span>
              {batch ? (
                <span aria-hidden="true" className={`flex size-4 shrink-0 items-center justify-center rounded-[5px] border ${picked ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--bg-surface)]' : 'border-[var(--line-strong)]'}`}>
                  {picked && <Check size={12} />}
                </span>
              ) : active && <CornerDownLeft aria-hidden="true" size={13} className="shrink-0 text-[var(--ink-3)]" />}
            </button>
          )
        })}
      </div>
      {!items.length && !error && (
        <div role="status" className="py-4 text-center text-[11px] text-[var(--ink-2)]">
          {loading ? t('common.loading') : t('agentBar.noMatches')}
          {!loading && activeTab !== 'all' && <button type="button" onClick={() => changeTab('all')} className="ml-2 cursor-pointer text-[var(--signal)]">{zh ? '查看全部' : 'Show all'}</button>}
        </div>
      )}
      <div className="weft-mention-footer">
        <button type="button" data-testid="mention-multi" aria-pressed={Boolean(batch)} onClick={toggleBatch}>
          <ListChecks size={14} />{batch ? t('common.cancel') : zh ? '多选' : 'Select multiple'}
        </button>
        {batch ? (
          <button type="button" className="weft-mention-commit" data-testid="mention-commit" onClick={commit} disabled={!batch.length}>
            {zh ? `插入 ${batch.length} 项` : `Insert ${batch.length}`} <kbd>{modKeyLabel()} ↵</kbd>
          </button>
        ) : <span>{zh ? '↑↓ 选择　↵ 插入　Esc 关闭' : '↑↓ Move　↵ Insert　Esc Close'}</span>}
      </div>
    </>
  )
}
