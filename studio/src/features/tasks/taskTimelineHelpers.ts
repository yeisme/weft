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

export const TIMELINE_SECTION_META: Record<
  TimelineSectionKey,
  { zh: string; en: string; dot: string; droppable: boolean }
> = {
  overdue: { zh: '已逾期', en: 'Overdue', dot: 'var(--danger)', droppable: false },
  today: { zh: '今天', en: 'Today', dot: 'var(--signal)', droppable: true },
  tomorrow: { zh: '明天', en: 'Tomorrow', dot: 'var(--star)', droppable: true },
  week: { zh: '本周', en: 'This Week', dot: 'var(--ink-2)', droppable: true },
  upcoming: { zh: '后续排期', en: 'Upcoming', dot: 'var(--ink-3)', droppable: true },
  unscheduled: { zh: '未排期', en: 'No Date', dot: 'var(--line-strong)', droppable: true },
}

export const TIMELINE_QUICK_CHIP_LABELS: Record<TimelineDropBucket, { zh: string; en: string }> = {
  today: { zh: '今天', en: 'Today' },
  tomorrow: { zh: '明天', en: 'Tomorrow' },
  week: { zh: '本周', en: 'This Week' },
  upcoming: { zh: '下周', en: 'Next Week' },
  unscheduled: { zh: '无日期', en: 'No Date' },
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

export function formatTodayBadge(locale: 'zh-CN' | 'en', now: Date = new Date()): string {
  if (locale === 'zh-CN') {
    return `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAYS_ZH[now.getDay()]}`
  }
  return `${WEEKDAYS_EN[now.getDay()]}, ${MONTHS_EN[now.getMonth()]} ${now.getDate()}`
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
