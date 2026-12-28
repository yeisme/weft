import { Fragment, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, ChevronRight } from 'lucide-react'
import { listConnectHosts, v3InteropQueryKeys, type ConnectHostCheckDTO, type ConnectPreviewOptions } from '../../api/endpoints/v3Interop'
import { Kinds } from '../../components/page/PageBar'
import { Part, Say } from '../../components/page/Part'
import { Skeleton } from '../../components/ui/Skeleton'
import { useI18n } from '../../i18n'
import { useV3InteropT } from '../../i18n/v3InteropCopy'
import { HostDetails } from './HostConnectParts'
import { hostShows, hostState, STATE_CLASS } from './hostWords'
import { countHostRegions, filterHostsByRegion, groupHostsByTier, type HostRegionFilter } from './v3InteropModel'
import './connectPages.css'

/** The tools Weft can be used from. Studio shows what to put into each of them and writes no file of theirs. */
export function HostConnectPanel() {
  const t = useV3InteropT()
  const zh = useI18n().locale === 'zh-CN'
  const [region, setRegion] = useState<HostRegionFilter>('all')
  const [openId, setOpenId] = useState<string | null>(null)
  const [opts, setOpts] = useState<ConnectPreviewOptions>({ http_mode: false, allow_write: false, toolset: 'full' })
  const [checks, setChecks] = useState<Record<string, ConnectHostCheckDTO>>({})
  const hostsQuery = useQuery({ queryKey: v3InteropQueryKeys.connectHosts, queryFn: ({ signal }) => listConnectHosts(signal), staleTime: 5 * 60_000, retry: false })
  const hosts = useMemo(() => hostsQuery.data?.hosts ?? [], [hostsQuery.data])
  const counts = countHostRegions(hosts)
  // Those that can show the most come first.
  const visible = groupHostsByTier(filterHostsByRegion(hosts, region)).flatMap((group) => group.hosts)

  return (
    <div data-testid="host-connect-panel">
      <Part name={zh ? '可以接的工具' : 'Tools'} count={counts.all || undefined}
        note={zh ? '点开一个，复制它要的配置。这里只给你看，不会改它的文件。' : 'Open one and copy its settings. Nothing is written to its files from here.'}>
        <div className="weft-subtabs">
          <Kinds label={t('connect.filterAria')} value={region} onChange={setRegion} options={[
            { value: 'all', label: t('connect.filterAll'), count: counts.all, testId: 'connect-filter-all' },
            { value: 'overseas', label: t('connect.filterOverseas'), count: counts.overseas, testId: 'connect-filter-overseas' },
            { value: 'domestic', label: t('connect.filterDomestic'), count: counts.domestic, testId: 'connect-filter-domestic' },
          ]} />
        </div>
        {hostsQuery.isError && (
          <Say tone="bad" role="status" testId="connect-hosts-error" icon={<AlertTriangle size={15} aria-hidden="true" />}>
            <span>{t('common.unavailable')}</span>
            <button type="button" className="weft-tool" onClick={() => void hostsQuery.refetch()}>{t('common.retry')}</button>
          </Say>
        )}
        <div data-testid="connect-host-matrix">
          {hostsQuery.isLoading && <div className="py-3" aria-busy="true"><Skeleton shape="line" lines={4} h={12} /></div>}
          {hostsQuery.isSuccess && visible.length === 0 && <p className="weft-part-none">{t('connect.empty')}</p>}
          {visible.map((h) => {
            const open = openId === h.id
            const state = hostState(checks[h.id]?.status, zh)
            return (
              <Fragment key={h.id}>
                <div className="weft-line">
                  <span className="weft-line-sign"><ChevronRight size={15} data-turn={open || undefined} aria-hidden="true" /></span>
                  <div className="weft-line-words">
                    <button type="button" className="weft-line-reach" data-testid={`connect-host-${h.id}`} aria-expanded={open} onClick={() => setOpenId(open ? null : h.id)}>{h.name}</button>
                  </div>
                  <div className="weft-line-facts">
                    {state && <span className={STATE_CLASS[state.tone]}>{state.word}</span>}
                    <span>{hostShows(h.ui_support, zh)}</span>
                  </div>
                </div>
                {open && <HostDetails host={h} opts={opts} onOpts={setOpts} check={checks[h.id]} onCheck={(result) => setChecks((was) => ({ ...was, [h.id]: result }))} />}
              </Fragment>
            )
          })}
        </div>
      </Part>
    </div>
  )
}
