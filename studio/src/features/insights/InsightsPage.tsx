import { useEffect, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Download, RefreshCw } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getCreatorInsights, type CreatorInsightsV2Response } from '../../api/endpoints/insights'
import { listProjects } from '../../api/endpoints/projects'
import { listTasks, tasksQueryKeys } from '../../api/endpoints/tasks'
import { buildLibraryUrl } from '../../app/router'
import { ToolMenu } from '../../components/page/PageTools'
import { Part, Sheet } from '../../components/page/Part'
import { AsyncState } from '../../components/ui/AsyncState'
import { PageFrame } from '../../components/ui/PageFrame'
import { PartialDataNotice } from '../../components/ui/PartialDataNotice'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore } from '../../state/ui'
import { fileSize } from '../vault/FileCover'
import { isOwnTag } from '../vault/place/tagWords'
import { DaysChart } from './DaysChart'
import './insights.css'
import { countByDay, lastDays, sumDays } from './insightsDays'
import { buildInsightsCsv, buildInsightsJson, downloadTextFile } from './insightsExport'
import { InsightsTools } from './InsightsTools'
import { InsightsWork } from './InsightsWork'
import { RankedList } from './RankedList'
import { WeeklyGoal } from './WeeklyGoal'

type Next = CreatorInsightsV2Response['funnel']['next_actions'][number]
const most = (a: { count: number }, b: { count: number }) => b.count - a.count

/** How the collecting and the work go: a few numbers, thirty days, what there is most of, and what could be done next. All of it leads on. */
export function InsightsPage() {
  const { locale, t } = useI18n()
  const zh = locale === 'zh-CN'
  const navigate = useNavigate()
  const insights = useQuery({ queryKey: [...queryKeys.insights, locale] as const, queryFn: ({ signal }) => getCreatorInsights(locale, signal), staleTime: 10_000 })
  const tasks = useQuery({ queryKey: tasksQueryKeys.all, queryFn: ({ signal }) => listTasks(undefined, signal), staleTime: 30_000, retry: false })
  const docs = useQuery({ queryKey: queryKeys.projectsAll, queryFn: ({ signal }) => listProjects(undefined, signal), staleTime: 30_000, retry: false })
  const data = insights.data
  const { hash, key } = useLocation()
  const loaded = Boolean(data)
  // A direct link can arrive before the data. A refresh must not pull the reader back to the heading.
  useEffect(() => {
    if (!loaded || !hash.startsWith('#insights-')) return
    const section = document.getElementById(hash.slice(1))
    const heading = section?.querySelector('h2')
    if (!section || !heading) return
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
    section.scrollIntoView?.({ block: 'start' })
  }, [hash, key, loaded])
  const days = useMemo(() => lastDays(
    data?.distribution.daily_velocity ?? [],
    countByDay((tasks.data?.items ?? []).filter((task) => task.status === 'done').map((task) => task.updated_at || task.created_at)),
    countByDay((docs.data?.items ?? []).map((doc) => doc.updated_at || doc.created_at)),
  ), [data, docs.data, tasks.data])
  const sum = sumDays(days)
  const others = [tasks, docs]
  const find = (q: string) => navigate(buildLibraryUrl({ q }))
  const save = (kind: 'csv' | 'json') => {
    if (!data) return
    downloadTextFile(`weft-insights.${kind}`, kind === 'csv' ? buildInsightsCsv(data) : buildInsightsJson(data), kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8')
    useUIStore.getState().pushToast({ tone: 'success', title: zh ? '已存到下载文件夹' : 'Saved to your downloads' })
  }

  /** What the server found, in the words of the pages it leads to. */
  const next = (act: Next): { words: string; go: () => void } => {
    const n = act.count
    if (act.id === 'untagged_sparks') return { words: zh ? `收集箱里有 ${n} 个素材还没有标签` : `${n} sparks have no tag yet`, go: () => find(act.query) }
    if (act.id === 'high_rated_sparks') return { words: zh ? `收集箱里有 ${n} 个素材给了四星以上，可以用起来` : `${n} sparks have four stars or more and wait to be used`, go: () => find(act.query) }
    if (act.id === 'stale_projects') return { words: zh ? `${n} 份文档超过 7 天没有动` : `${n} documents have not been touched for 7 days`, go: () => navigate('/build') }
    if (act.id === 'ready_monetize') return { words: zh ? `${n} 份文档已经定稿，可以交付` : `${n} documents are ready to be delivered`, go: () => navigate('/share') }
    return { words: act.title, go: () => find(act.query) }
  }

  const page = (inside: React.ReactNode) => (
    <PageFrame testId="insights-page" title={t('insights.title')}
      toolbar={<p className="weft-page-about">{zh ? '收了什么，做到哪一步，谁帮了忙' : 'What came in, how far it got, and who helped'}</p>}
      actions={(
        <>
          <ToolMenu name="insights-export" testId="insights-export" label={zh ? '导出' : 'Export'} text={zh ? '导出' : 'Export'} icon={<Download size={15} strokeWidth={1.8} />}
            items={[{ id: 'csv', label: zh ? '表格（CSV）' : 'Table (CSV)', disabled: !data, onSelect: () => save('csv') }, { id: 'json', label: zh ? '数据（JSON）' : 'Data (JSON)', disabled: !data, onSelect: () => save('json') }]} />
          <Tooltip label={t('common.refresh')} side="bottom">
            <button type="button" className="weft-icon-btn" aria-label={t('common.refresh')} onClick={() => { for (const query of [insights, ...others]) void query.refetch() }}><RefreshCw size={15} strokeWidth={1.8} /></button>
          </Tooltip>
        </>
      )}>{inside}</PageFrame>
  )
  if (!data) return page(<AsyncState isLoading={!insights.isError} error={insights.error} onRetry={() => { for (const query of [insights, ...others]) void query.refetch() }}><span /></AsyncState>)

  const { distribution: dist, funnel, telemetry, studio_pulse: pulse } = data
  const digestNote = () => {
    const unread = pulse?.research_unread ?? 0
    const total = pulse?.research_digests_total ?? 0
    if (unread) return zh ? `${unread} 份简报没看` : `${unread} unread digest${unread === 1 ? '' : 's'}`
    if (total) return zh ? `收到过 ${total} 份简报` : `${total} digest${total === 1 ? '' : 's'} so far`
    return zh ? '还没有简报' : 'No digests yet'
  }
  const pairs = [...(data.tag_cooccurrence ?? dist.tag_cooccurrence ?? [])].filter((pair) => pair.count > 0 && isOwnTag(pair.tag_a) && isOwnTag(pair.tag_b)).sort((a, b) => b.count - a.count).slice(0, 6)
  const figure = (id: string, name: string, value: string, note: string, go: () => void) => (
    <button key={id} type="button" className="weft-figure" data-testid={`insights-figure-${id}`} onClick={go}><small>{name}</small><b>{value}</b><p>{note}</p></button>
  )

  return page(
    <>
      {others.some((query) => query.isError) && <PartialDataNotice testId="insights-partial-warning" body={zh ? '任务或文档没能读出来，下面少了它们的部分。' : 'Tasks or documents could not be read, so their parts are missing below.'} retryLabel={zh ? '再试一次' : 'Try again'} onRetry={() => { for (const query of others) void query.refetch() }} />}
      <Sheet>
        <Part name={zh ? '现在' : 'Now'} id="insights-now" testId="insights-now">
          <div className="weft-figures pt-2.5 pb-1" data-six="">
            {figure('assets', zh ? '素材' : 'Assets', dist.total_assets.toLocaleString(), zh ? `最近 7 天收了 ${sum.week.toLocaleString()} 个` : `${sum.week.toLocaleString()} in the last 7 days`, () => find('added:7d'))}
            {pulse && figure('tasks', zh ? '做完的任务' : 'Tasks done', pulse.tasks_total ? `${pulse.tasks_done} / ${pulse.tasks_total}` : '0', !pulse.tasks_total ? (zh ? '还没有任务' : 'No tasks yet') : zh ? `${pulse.tasks_in_progress} 件在做` : `${pulse.tasks_in_progress} in progress`, () => navigate('/tasks'))}
            {figure('docs', zh ? '在写的文档' : 'Documents under way', String(funnel.active_projects), zh ? `${funnel.realized_projects} 份已定稿` : `${funnel.realized_projects} ready`, () => navigate('/build'))}
            {pulse && figure('topics', zh ? '在跟的话题' : 'Topics followed', String(pulse.research_watches_active), digestNote(), () => navigate('/topics'))}
            {figure('tagged', zh ? '有标签的素材' : 'Assets with tags', `${dist.tagged_pct}%`, dist.untagged_count > 0 ? (zh ? `${dist.untagged_count} 个还没有` : `${dist.untagged_count} without`) : zh ? '都有了' : 'All of them', () => (dist.untagged_count > 0 ? find('-has:tag') : navigate('/tags')))}
            {figure('size', zh ? '占用空间' : 'Space used', fileSize(dist.total_bytes), zh ? '都在这台机器上' : 'All on this machine', () => navigate('/settings/runtime'))}
          </div>
        </Part>

        <Part name={zh ? '最近 30 天' : 'Last 30 days'} id="insights-days" testId="insights-days-part"
          note={sum.total ? (zh ? `收了 ${sum.total} 个素材，有 ${sum.active} 天在收。点一天看那天收了什么。` : `${sum.total} asset${sum.total === 1 ? '' : 's'} on ${sum.active} day${sum.active === 1 ? '' : 's'}. Select a day to see what came in.`) : zh ? '还没有收进来素材。' : 'Nothing came in yet.'}>
          <DaysChart days={days} onDay={(date) => find(`added:${date}`)} />
          <WeeklyGoal week={sum.week} streak={sum.streak} />
        </Part>

        {funnel.next_actions.length > 0 && (
          <Part name={zh ? '接下来可以' : 'What to do next'} testId="insights-next">
            {funnel.next_actions.slice(0, 6).map((act) => {
              const { words, go } = next(act)
              return <div key={act.id} className="weft-line"><button type="button" className="weft-line-name weft-line-reach" data-testid={`insights-next-${act.id}`} onClick={go}>{words}</button></div>
            })}
          </Part>
        )}

        <Part name={zh ? '素材' : 'Assets'} id="insights-kinds" testId="insights-kinds">
          <div className="weft-ranked-row">
            <RankedList title={zh ? '是什么' : 'What they are'} testId="insights-media" empty="—" onPick={(kind) => find(`type:${kind}`)} items={dist.by_media_kind.filter((item) => item.count).sort(most).map((item) => ({ id: item.kind, name: t(`media.${item.kind}` as 'media.image'), count: item.count }))} />
            <RankedList title={zh ? '从哪里来' : 'Where they are from'} testId="insights-sources" empty="—" onPick={(source) => find(`source:${source}`)} items={dist.by_source_type.filter((item) => item.count).sort(most).map((item) => ({ id: item.source, name: t(`source.${item.source}` as 'source.local'), count: item.count }))} />
            <RankedList title={zh ? '走到哪一步' : 'How far they got'} testId="insights-stages" empty="—" onPick={(stage) => find(`stage:${stage}`)} items={funnel.stages.map((item) => ({ id: item.stage, name: t(`stage.${item.stage}` as const), count: item.count }))} />
          </div>
        </Part>

        <Part name={zh ? '标签和颜色' : 'Tags and colours'} id="insights-tags" testId="insights-tags">
          <div className="weft-ranked-row">
            <RankedList title={zh ? '用得最多' : 'Used the most'} testId="insights-top-tags" empty={zh ? '还没有标签' : 'No tags yet'} onPick={(tag) => find(`tag:${tag}`)} items={dist.top_tags.filter((item) => isOwnTag(item.tag)).slice(0, 6).map((item) => ({ id: item.tag, name: item.tag, count: item.count }))} />
            <RankedList title={zh ? '常在一起' : 'Often together'} testId="insights-pairs" empty={zh ? '一个素材有两个以上标签时，这里会列出常在一起的' : 'Assets with two tags or more show here which go together'} onPick={(id) => { const [a, b] = id.split('\n'); find(`tag:${a} tag:${b}`) }}
              items={pairs.map((pair) => ({ id: `${pair.tag_a}\n${pair.tag_b}`, name: `${pair.tag_a} + ${pair.tag_b}`, count: pair.count }))} />
          </div>
          {dist.top_colors.length > 0 && (
            <div className="weft-tones" role="group" aria-label={zh ? '最常见的颜色' : 'The most common colours'}>
              {dist.top_colors.slice(0, 8).map((hex) => (
                <Tooltip key={hex} label={hex}>
                  <button type="button" aria-label={zh ? `找相近颜色 ${hex}` : `Find colours like ${hex}`} style={{ backgroundColor: hex }} onClick={() => find(`color:${hex}`)} />
                </Tooltip>
              ))}
            </div>
          )}
        </Part>

        <InsightsWork docs={docs.data?.items ?? []} tasks={tasks.data?.items ?? []} />
        <InsightsTools pulse={pulse} telemetry={telemetry} />
      </Sheet>
    </>,
  )
}
