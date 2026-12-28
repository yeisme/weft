import { useMemo, useState } from 'react'
import type { AssetDTO } from '../../../api/types.gen'
import { useIsMobile } from '../../../app/useIsMobile'
import { Part, Sheet } from '../../../components/page/Part'
import { useI18n } from '../../../i18n'
import { day } from '../../../i18n/ago'
import { Shelf, type ShelfProps } from './Shelf'

/** The day of a date where the person is, as a number that grows by one from day to day. */
const dayNumber = (time: string | number) => {
  const date = new Date(time)
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

/** Things by the day they came in, the latest day first. Within a day they keep the order they have. */
export function byDay(items: readonly AssetDTO[]): { at: number; assets: AssetDTO[] }[] {
  const days = new Map<number, AssetDTO[]>()
  for (const asset of items) {
    const at = dayNumber(asset.created_at)
    days.set(at, [...(days.get(at) ?? []), asset])
  }
  return [...days].sort(([a], [b]) => b - a).map(([at, assets]) => ({ at, assets }))
}

/** When things came in: every day with all of its pictures in small, like a contact sheet. */
export function ObjectDays(props: ShelfProps) {
  const zh = useI18n().locale === 'zh-CN'
  const isMobile = useIsMobile()
  const { items } = props
  const days = useMemo(() => byDay(items), [items])
  const [today] = useState(() => dayNumber(Date.now()))
  const name = (at: number, first: AssetDTO) => (at === today ? (zh ? '今天' : 'Today') : at === today - 1 ? (zh ? '昨天' : 'Yesterday') : day(first.created_at, zh))
  return (
    <Shelf {...props} testId="library-timeline-view">
      {({ tile }) => (
        <Sheet className="obj-days">
          {days.map(({ at, assets }) => (
            <Part key={at} testId={`day-${at}`} name={name(at, assets[0])} count={assets.length} note={new Date(assets[0].created_at).toLocaleDateString(zh ? 'zh-CN' : 'en', { weekday: 'long' })}>
              <div className="obj-day">{assets.map((asset) => tile(asset, isMobile ? 160 : 300, isMobile ? 84 : 118))}</div>
            </Part>
          ))}
        </Sheet>
      )}
    </Shelf>
  )
}
