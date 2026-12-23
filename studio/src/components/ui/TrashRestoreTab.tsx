import { useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  FileText,
  Film,
  Globe,
  Image as ImageIcon,
  Loader2,
  Music,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { audioQueryKeys } from '../../api/endpoints/audio'
import {
  historyQueryKeys,
  listChanges,
  purgeTrashItem,
  redoChange,
  restoreTrash,
  trashQuery,
  undoChange,
  type TrashAssetDTO,
} from '../../api/endpoints/changes'
import type { ChangeLogItemDTO } from '../../api/types.gen'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { EmptyState } from './EmptyState'

const KIND_ICONS: Record<string, LucideIcon> = {
  image: ImageIcon,
  video: Film,
  audio: Music,
  interactive: Globe,
  document: FileText,
}

/** Compact relative age for an ISO timestamp, localized for zh-CN and en. */
export function formatAge(iso: string, now = Date.now(), locale = 'en'): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const sec = Math.max(0, Math.floor((now - then) / 1000))
  const zh = locale === 'zh-CN'
  if (sec < 60) return zh ? '刚刚' : `${sec}s`
  if (sec < 3600) return zh ? `${Math.floor(sec / 60)} 分钟前` : `${Math.floor(sec / 60)}m`
  if (sec < 86_400) return zh ? `${Math.floor(sec / 3600)} 小时前` : `${Math.floor(sec / 3600)}h`
  return zh ? `${Math.floor(sec / 86_400)} 天前` : `${Math.floor(sec / 86_400)}d`
}

function localizeServerSummary(summary: string, locale: string): string {
  if (locale !== 'zh-CN') return summary
  // A folder name is everything after the prefix, kept as sent: it may hold spaces, quotes or the word "folder".
  const smart = /^Deleted smart folder (.*)$/s.exec(summary)
  if (smart) return `删除智能文件夹「${smart[1]}」`
  const folder = /^Deleted folder (.*)$/s.exec(summary)
  if (folder) return `删除文件夹「${folder[1]}」`
  const del = /^Deleted\s+(\d+)\s+assets?$/i.exec(summary.trim())
  if (del) return `移入回收站 ${del[1]} 项资产`
  const upd = /^Updated\s+(\d+)\s+assets?$/i.exec(summary.trim())
  if (upd) return `批量更新 ${upd[1]} 项资产`
  const tag = /^Tagged\s+(\d+)\s+assets?$/i.exec(summary.trim())
  if (tag) return `批量打标 ${tag[1]} 项资产`
  return summary
}

/** A restored/undone asset change reaches the library, facets, tags, trash and the audio list. */
export function invalidateLibraryQueries(qc: QueryClient): void {
  for (const queryKey of [
    historyQueryKeys.trash,
    historyQueryKeys.changes,
    queryKeys.vaultAssetsAll,
    queryKeys.vaultCollectionsAll,
    queryKeys.vaultFacets,
    queryKeys.tags,
    queryKeys.insights,
    audioQueryKeys.all,
  ]) {
    void qc.invalidateQueries({ queryKey })
  }
}

export function TrashRestoreTab({ readOnly = false }: { readOnly?: boolean }) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const query = useQuery(trashQuery)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({})

  const items = query.data?.items ?? []

  const run = async (item: TrashAssetDTO, action: 'restore' | 'purge') => {
    if (readOnly || busyId) return
    setBusyId(item.id)
    setConfirmId(null)
    try {
      if (action === 'restore') await restoreTrash([item.id])
      else await purgeTrashItem(item.id)
      invalidateLibraryQueries(qc)
      pushToast({
        tone: 'success',
        title: t(action === 'restore' ? 'trash.restoredToast' : 'trash.purgedToast', {
          title: item.title || item.id,
        }),
      })
    } catch {
      pushToast({
        tone: 'error',
        title: t('trash.failed'),
      })
    } finally {
      setBusyId(null)
    }
  }

  if (query.isError) {
    return <p className="py-6 text-center text-[11px] text-[var(--ink-3)]">{t('trash.error')}</p>
  }
  if (query.isLoading) {
    return (
      <p className="flex items-center justify-center gap-1.5 py-6 text-[11px] text-[var(--ink-3)]">
        <Loader2 className="h-3 w-3 animate-spin" />
        {t('trash.loading')}
      </p>
    )
  }
  if (items.length === 0) {
    return (
      <EmptyState
        testId="trash-empty"
        variant="inline"
        icon={<Trash2 className="h-3.5 w-3.5" />}
        title={t('trash.empty')}
      />
    )
  }

  return (
    <ul data-testid="trash-list" className="max-h-72 space-y-1 overflow-y-auto pr-0.5">
      {items.map((item) => {
        const Icon = KIND_ICONS[item.media_kind] ?? FileText
        const busy = busyId === item.id
        const confirming = confirmId === item.id
        const showThumb = Boolean(item.thumb_url) && !brokenThumbs[item.id]
        const urgent = item.retention_days_left <= 3
        return (
          <li
            key={item.id}
            data-testid={`trash-item-${item.id}`}
            className="flex items-center gap-2.5 rounded-[var(--radius-control)] bg-[var(--bg-well)] p-1.5"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-[var(--radius-control-sm)] bg-[var(--bg-well)]">
              {showThumb ? (
                <img
                  src={item.thumb_url}
                  alt={item.title}
                  loading="lazy"
                  onError={() => setBrokenThumbs((prev) => ({ ...prev, [item.id]: true }))}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Icon className="h-4 w-4 text-[var(--ink-3)]" />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-medium text-[var(--ink)]">
                {item.title || item.id}
              </span>
              <span className="flex items-center gap-1.5 text-[10px] text-[var(--ink-3)]">
                <span className="truncate">
                  {t('trash.deletedAt', { time: formatAge(item.deleted_at, undefined, locale) })}
                </span>
                <span
                  data-testid={`trash-retention-${item.id}`}
                  className={`shrink-0 font-medium ${urgent ? 'text-[var(--danger)]' : 'text-[var(--ink-2)]'}`}
                >
                  {item.retention_days_left <= 0
                    ? t('trash.retentionLast')
                    : t('trash.retention', { days: item.retention_days_left })}
                </span>
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-0.5">
              <button
                type="button"
                data-testid={`trash-restore-${item.id}`}
                disabled={readOnly || busyId !== null}
                title={t('trash.restore')}
                aria-label={t('trash.restore')}
                onClick={() => void run(item, 'restore')}
                className="flex h-6 w-6 items-center justify-center rounded-[7px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-35 cursor-pointer"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
              </button>
              <button
                type="button"
                data-testid={`trash-purge-${item.id}`}
                disabled={readOnly || busyId !== null}
                title={confirming ? t('trash.purgeConfirm') : t('trash.purge')}
                aria-label={confirming ? t('trash.purgeConfirm') : t('trash.purge')}
                onClick={() => (confirming ? void run(item, 'purge') : setConfirmId(item.id))}
                onBlur={() => setConfirmId((id) => (id === item.id ? null : id))}
                className={`flex h-6 items-center justify-center gap-1 rounded-[7px] transition-colors disabled:pointer-events-none disabled:opacity-35 cursor-pointer ${
                  confirming
                    ? 'border border-[var(--danger-border)] bg-[var(--danger-bg)] px-1.5 text-[10px] font-medium text-[var(--danger)]'
                    : 'w-6 text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)]'
                }`}
              >
                <Trash2 className="h-3 w-3" />
                {confirming && <span>{t('trash.purgeConfirm')}</span>}
              </button>
            </span>
          </li>
        )
      })}
    </ul>
  )
}

/** Server-side change log with per-change Undo / Redo (acts on the vault, not this session). */
export function ServerChangesList({ readOnly, hiddenIds }: { readOnly: boolean; hiddenIds: ReadonlySet<string> }) {
  const { t, locale } = useI18n()
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [busyId, setBusyId] = useState<string | null>(null)
  const query = useQuery({
    queryKey: [...historyQueryKeys.changes, 'popover'],
    queryFn: ({ signal }) => listChanges(30, signal),
    staleTime: 5_000,
    retry: false,
  })
  // Changes already tracked as a session step (serverChangeId) are undone/redone from that list.
  const items = (query.data?.items ?? []).filter((item) => !hiddenIds.has(item.id))

  const toggle = async (item: ChangeLogItemDTO) => {
    if (readOnly || busyId) return
    setBusyId(item.id)
    try {
      const redoing = item.undone
      const res = redoing ? await redoChange(item.id) : await undoChange(item.id)
      invalidateLibraryQueries(qc)
      pushToast({
        tone: 'success',
        title: t(redoing ? 'undo.serverRedoneToast' : 'undo.serverUndoneToast', {
          count: res.restored_count,
        }),
      })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <div data-testid="undo-server-section">
      <div className="mb-1 px-1.5 text-[10px] font-medium uppercase tracking-wider text-[var(--ink-3)]">
        {t('undo.serverSection')} ({items.length})
      </div>
      {query.isLoading ? (
        <div className="flex justify-center py-2 text-[var(--ink-3)]">
          <Loader2 className="h-3 w-3 animate-spin" />
        </div>
      ) : items.length === 0 ? (
        <div className="px-2 py-2 text-[11px] text-[var(--ink-3)]">{t('undo.serverEmpty')}</div>
      ) : (
        <div className="space-y-0.5">
          {items.map((item) => (
            <div
              key={item.id}
              data-testid={`undo-server-item-${item.id}`}
              className="flex items-center justify-between gap-2 rounded-[8px] px-2 py-1.5 hover:bg-[var(--bg-hover)]"
            >
              <span className="min-w-0">
                <span
                  className={`block truncate text-[11px] ${item.undone ? 'text-[var(--ink-3)] line-through' : 'text-[var(--ink)]'}`}
                >
                  {localizeServerSummary(item.summary, locale)}
                </span>
                <span className="block truncate text-[10px] text-[var(--ink-3)]">
                  {item.actor === 'user' ? (locale === 'zh-CN' ? '我' : 'You') : item.actor} · {t('undo.serverAffected', { count: item.affected_count })}
                  {item.undone ? ` · ${t('undo.serverUndone')}` : ''}
                </span>
              </span>
              <button
                type="button"
                data-testid={`undo-server-${item.undone ? 'redo' : 'undo'}-${item.id}`}
                disabled={readOnly || busyId !== null}
                onClick={() => void toggle(item)}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-[7px] border border-[var(--line)] bg-[var(--bg-surface)] px-1.5 text-[10px] font-medium text-[var(--ink-2)] transition-colors hover:border-[var(--line-strong)] hover:text-[var(--ink)] disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
              >
                {busyId === item.id ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : item.undone ? (
                  <Redo2 className="h-3 w-3" />
                ) : (
                  <Undo2 className="h-3 w-3" />
                )}
                <span>{item.undone ? t('undo.redo') : t('undo.undo')}</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
