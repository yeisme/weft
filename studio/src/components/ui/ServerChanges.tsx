import { useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Redo2, Undo2 } from 'lucide-react'
import { audioQueryKeys } from '../../api/endpoints/audio'
import { historyQueryKeys, listChanges, redoChange, undoChange } from '../../api/endpoints/changes'
import type { ChangeLogItemDTO } from '../../api/types.gen'
import { refreshFolders } from '../../features/vault/folders/useFolderActions'
import { useI18n } from '../../i18n'
import { ago } from '../../i18n/ago'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'

/** The server writes its log in English. A folder name is everything after the prefix: it may hold spaces, quotes or the word "folder". */
function inChinese(summary: string): string {
  for (const [pattern, words] of [
    [/^Deleted smart folder (.*)$/s, '删除智能文件夹「$1」'], [/^Deleted folder (.*)$/s, '删除文件夹「$1」'],
    [/^Moved folder (.*) to the trash$/s, '把文件夹「$1」移到回收站'], [/^Moved (\d+) items? to the trash$/s, '把 $1 项移到回收站'],
    [/^Put back folder (.*)$/s, '放回文件夹「$1」'], [/^Put back (\d+) items?$/s, '放回 $1 项'],
    [/^Moved (\d+) folders?$/s, '移动 $1 个文件夹'], [/^Moved folder (.*)$/s, '移动文件夹「$1」'],
    [/^Deleted\s+(\d+)\s+assets?$/i, '把 $1 个素材移到回收站'], [/^Updated\s+(\d+)\s+assets?$/i, '修改 $1 个素材'], [/^Tagged\s+(\d+)\s+assets?$/i, '给 $1 个素材加标签'],
  ] as const) {
    if (pattern.test(summary.trim())) return summary.trim().replace(pattern, words)
  }
  return summary
}

export function invalidateLibraryQueries(qc: QueryClient): void {
  refreshFolders(qc)
  for (const queryKey of [historyQueryKeys.changes, queryKeys.tags, queryKeys.insights, audioQueryKeys.all]) void qc.invalidateQueries({ queryKey })
}

/** What was changed before this window was opened, or by somebody else. Each of it can be taken back. */
export function ServerChanges({ readOnly, hiddenIds }: { readOnly: boolean; hiddenIds: ReadonlySet<string> }) {
  const { t, locale } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const pushToast = useUIStore((s) => s.pushToast)
  const [busy, setBusy] = useState<string | null>(null)
  const query = useQuery({ queryKey: [...historyQueryKeys.changes, 'popover'], queryFn: ({ signal }) => listChanges(30, signal), staleTime: 5_000, retry: false })
  const items = (query.data?.items ?? []).filter((item) => !hiddenIds.has(item.id))

  const toggle = async (item: ChangeLogItemDTO) => {
    setBusy(item.id)
    try {
      const res = item.undone ? await redoChange(item.id) : await undoChange(item.id)
      invalidateLibraryQueries(qc)
      pushToast({ tone: 'success', title: t(item.undone ? 'undo.serverRedoneToast' : 'undo.serverUndoneToast', { count: res.restored_count }) })
    } catch {
      pushToast({ tone: 'error', title: t('common.actionFailed') })
    } finally {
      setBusy(null)
    }
  }

  if (!items.length) return null
  return (
    <section data-testid="undo-server-section">
      <h4 className="px-2 pt-3 pb-1 text-[12px] leading-[18px] font-medium text-[var(--ink-3)]">{t('undo.serverSection')}</h4>
      {items.map((item) => (
        <div key={item.id} data-testid={`undo-server-item-${item.id}`} className="weft-history-row" data-undone={item.undone || undefined}>
          <span className="min-w-0 flex-1">
            <b>{zh ? inChinese(item.summary) : item.summary}</b>
            <small>{[item.actor === 'user' ? (zh ? '你' : 'You') : item.actor, ago(item.created_at, zh)].filter(Boolean).join(' · ')}</small>
          </span>
          <button type="button" className="weft-icon-btn" data-size="sm" disabled={readOnly || busy !== null} data-testid={`undo-server-${item.undone ? 'redo' : 'undo'}-${item.id}`}
            aria-label={item.undone ? t('undo.redo') : t('undo.undo')} title={item.undone ? t('undo.redo') : t('undo.undo')} onClick={() => void toggle(item)}>
            {item.undone ? <Redo2 size={14} /> : <Undo2 size={14} />}
          </button>
        </div>
      ))}
    </section>
  )
}
