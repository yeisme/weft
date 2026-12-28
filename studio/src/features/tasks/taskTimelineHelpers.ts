import { normalizeDateInput } from './taskHelpers'

export const TASK_DND_MIME = 'application/x-weft-task-id'

export type TimelineSectionKey =
  | 'overdue'
  | 'today'
  | 'tomorrow'
  | 'week'
  | 'upcoming'
  | 'unscheduled'

export type TimelineDropBucket = Exclude<TimelineSectionKey, 'overdue'>

export const TIMELINE_SECTIONS: readonly TimelineSectionKey[] = [
  'overdue',
  'today',
  'tomorrow',
  'week',
  'upcoming',
  'unscheduled',
]

export const TIMELINE_QUICK_BUCKETS: readonly TimelineDropBucket[] = [
  'today',
  'tomorrow',
  'week',
  'upcoming',
  'unscheduled',
]

/** Dropping a task on one of these gives it that date. Nobody can put a thing into the past. */
export const TIMELINE_SECTION_META: Record<TimelineSectionKey, { zh: string; en: string; droppable: boolean }> = {
  overdue: { zh: '过期了', en: 'Overdue', droppable: false },
  today: { zh: '今天', en: 'Today', droppable: true },
  tomorrow: { zh: '明天', en: 'Tomorrow', droppable: true },
  week: { zh: '7 天内', en: 'Next 7 days', droppable: true },
  upcoming: { zh: '以后', en: 'Later', droppable: true },
  unscheduled: { zh: '没定日期', en: 'No date', droppable: true },
}

export const TIMELINE_QUICK_CHIP_LABELS: Record<TimelineDropBucket, { zh: string; en: string }> = {
  today: { zh: '今天', en: 'Today' },
  tomorrow: { zh: '明天', en: 'Tomorrow' },
  week: { zh: '3 天后', en: 'In 3 days' },
  upcoming: { zh: '7 天后', en: 'In 7 days' },
  unscheduled: { zh: '不定日期', en: 'No date' },
}

export function formatLocalYmd(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addLocalDays(base: Date, days: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + days)
}

export function diffLocalDays(ymd: string, base: Date = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd.trim())
  if (!match) return null
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  const targetUtc = Date.UTC(y, m - 1, d)
  const baseUtc = Date.UTC(base.getFullYear(), base.getMonth(), base.getDate())
  return Math.round((targetUtc - baseUtc) / 86_400_000)
}

export function classifyTimelineBucket(
  dueAt?: string,
  now: Date = new Date(),
): TimelineSectionKey {
  const ymd = normalizeDateInput(dueAt)
  if (!ymd) return 'unscheduled'
  const diff = diffLocalDays(ymd, now)
  if (diff === null) return 'unscheduled'
  if (diff < 0) return 'overdue'
  if (diff === 0) return 'today'
  if (diff === 1) return 'tomorrow'
  if (diff <= 6) return 'week'
  return 'upcoming'
}

export function computeBucketIso(bucket: TimelineDropBucket, now: Date = new Date()): string {
  switch (bucket) {
    case 'today':
      return `${formatLocalYmd(addLocalDays(now, 0))}T23:59:59Z`
    case 'tomorrow':
      return `${formatLocalYmd(addLocalDays(now, 1))}T23:59:59Z`
    case 'week':
      return `${formatLocalYmd(addLocalDays(now, 3))}T23:59:59Z`
    case 'upcoming':
      return `${formatLocalYmd(addLocalDays(now, 7))}T23:59:59Z`
    case 'unscheduled':
      return ''
  }
}

export function computePostponeOneDayIso(
  currentDueAt?: string,
  now: Date = new Date(),
): string {
  const ymd = normalizeDateInput(currentDueAt)
  if (ymd) {
    const diff = diffLocalDays(ymd, now)
    if (diff !== null && diff >= 0) {
      const [y, m, d] = ymd.split('-').map(Number)
      const next = new Date(y, m - 1, d + 1)
      return `${formatLocalYmd(next)}T23:59:59Z`
    }
  }
  return computeBucketIso('tomorrow', now)
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
const MONTHS_EN = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

/** What stands beside the number of the day. */
export function monthAndWeekday(locale: 'zh-CN' | 'en', now: Date = new Date()): string {
  return locale === 'zh-CN' ? `${now.getMonth() + 1}月 ${WEEKDAYS_ZH[now.getDay()]}` : `${MONTHS_EN[now.getMonth()]}, ${WEEKDAYS_EN[now.getDay()]}`
}

/** A date as people say it: the day of the week while it is near, and the year only when it is another one. */
export function dueWords(dueAt: string | undefined, locale: 'zh-CN' | 'en', now: Date = new Date()): string {
  const ymd = normalizeDateInput(dueAt)
  const away = ymd ? diffLocalDays(ymd, now) : null
  if (away === null) return ''
  const zh = locale === 'zh-CN'
  if (away === 0) return zh ? '今天' : 'Today'
  if (away === 1) return zh ? '明天' : 'Tomorrow'
  if (away === -1) return zh ? '昨天' : 'Yesterday'
  const [y, m, d] = ymd.split('-').map(Number)
  if (away > 1 && away < 7) return (zh ? WEEKDAYS_ZH : WEEKDAYS_EN)[new Date(y, m - 1, d).getDay()]
  const day = zh ? `${m}月${d}日` : `${MONTHS_EN[m - 1]} ${d}`
  return y === now.getFullYear() ? day : zh ? `${y}年${day}` : `${day}, ${y}`
}

export function writeDraggedTaskId(dt: DataTransfer | null | undefined, taskId: string): void {
  if (!dt) return
  try {
    dt.effectAllowed = 'move'
    dt.setData(TASK_DND_MIME, taskId)
    dt.setData('text/plain', taskId)
  } catch {
    // Synthetic test environments may pass partial DataTransfer stubs.
  }
}

/** While a thing is still held, a browser only says what kind it is. */
export const hasDraggedTask = (dt: DataTransfer | null | undefined) => Boolean(dt?.types && [...dt.types].includes(TASK_DND_MIME))

export function readDraggedTaskId(
  dt: DataTransfer | null | undefined,
  fallbackId: string | null,
): string {
  if (dt && typeof dt.getData === 'function') {
    try {
      const custom = dt.getData(TASK_DND_MIME)?.trim()
      if (custom) return custom
      const plain = dt.getData('text/plain')?.trim()
      if (plain) return plain
    } catch {
      // Ignore partial DataTransfer stubs.
    }
  }
  return fallbackId ?? ''
}
