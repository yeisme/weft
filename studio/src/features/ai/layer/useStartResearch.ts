import { useCallback } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { captureUrl } from '../../../api/endpoints/capture'
import { getResearchSettings, researchRunKeys, startResearchRun, type ResearchRun, type StartResearchRunRequest } from '../../../api/endpoints/researchRuns'
import { useI18n } from '../../../i18n'
import { queryKeys } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { rememberRun } from './useResearchRuns'

export function useResearchSettings() {
  return useQuery({ queryKey: researchRunKeys.settings, queryFn: ({ signal }) => getResearchSettings(signal), staleTime: 60_000, retry: false })
}

/** Opens the conversation a run belongs to, where its steps and its report are. */
export function openResearch(run: Pick<ResearchRun, 'session_id'>): void {
  if (!run.session_id) return
  const ui = useUIStore.getState()
  ui.setActiveSessionId(run.session_id)
  ui.revealAiDrawer('thread')
}

/** Hands addresses to the Agent, from wherever they were given. The answer comes at once, the reading goes on behind it. */
export function useStartResearch() {
  const { locale } = useI18n()
  const qc = useQueryClient()
  return useCallback(async (body: Omit<StartResearchRunRequest, 'locale'>): Promise<ResearchRun> => {
    const { run } = await startResearchRun({ ...body, locale })
    rememberRun(qc, run)
    return run
  }, [locale, qc])
}

const hostOf = (url: string) => { try { return new URL(url).host.replace(/^www\./, '') } catch { return url } }

/**
 * Addresses pasted or dropped where there is no box to write in: they are kept in any case, and the Agent goes on to read
 * them unless that was switched off. Research that cannot start never costs the link.
 */
export function useTakeLinks() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const qc = useQueryClient()
  const start = useStartResearch()
  return useCallback(async (urls: string[], place: { origin: 'library' | 'capture'; collectionId?: string; tags?: string[]; question?: string }) => {
    const { pushToast } = useUIStore.getState()
    const where = hostOf(urls[0]) + (urls.length > 1 ? (zh ? ` 等 ${urls.length} 个链接` : ` and ${urls.length - 1} more`) : '')
    const settings = await qc.fetchQuery({ queryKey: researchRunKeys.settings, queryFn: ({ signal }) => getResearchSettings(signal), staleTime: 60_000, retry: false }).catch(() => null)
    if (settings?.auto) {
      try {
        const run = await start({ urls, origin: place.origin, collection_id: place.collectionId, tags: place.tags, question: place.question || undefined })
        pushToast({
          tone: 'success', title: zh ? `收到，去读 ${where}` : `Got it, reading ${where}`, description: zh ? '你可以先忙别的，报告会挂在链接下面。' : 'Carry on. The report will be under the link.',
          action: run.session_id ? { label: zh ? '看看' : 'Look', run: () => openResearch(run) } : undefined,
        })
        return
      } catch { /* the link itself is kept below */ }
    }
    let last: string | undefined
    for (const url of urls) last = (await captureUrl({ url, tags: place.tags, stage: 'spark', auto_tag: true, note: place.question || undefined })).asset.title
    for (const queryKey of [queryKeys.vaultAssetsAll, queryKeys.vaultFacets, queryKeys.tags]) void qc.invalidateQueries({ queryKey })
    pushToast({ tone: 'success', title: urls.length > 1 ? t('library.importedMany', { count: urls.length }) : t('library.importedOne', { title: last || where }) })
  }, [qc, start, t, zh])
}
