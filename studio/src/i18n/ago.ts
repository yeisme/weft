/** How long ago, in the words people use. After a month it is the day. */
export function ago(iso: string | number | undefined, zh: boolean, now = Date.now()): string {
  const then = typeof iso === 'number' ? iso : Date.parse(iso ?? '')
  if (Number.isNaN(then)) return ''
  const minutes = Math.floor(Math.max(0, now - then) / 60_000)
  if (minutes < 1) return zh ? '刚刚' : 'just now'
  if (minutes < 60) return zh ? `${minutes} 分钟前` : `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return zh ? `${hours} 小时前` : `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 31) return zh ? `${days} 天前` : `${days} day${days === 1 ? '' : 's'} ago`
  return day(then, zh, now)
}

/** The day, with the year only when it is another one. */
export function day(iso: string | number | undefined, zh: boolean, now = Date.now()): string {
  const date = new Date(iso ?? NaN)
  if (Number.isNaN(date.getTime())) return ''
  const sameYear = date.getFullYear() === new Date(now).getFullYear()
  return date.toLocaleDateString(zh ? 'zh-CN' : 'en', { year: sameYear ? undefined : 'numeric', month: zh ? 'long' : 'short', day: 'numeric' })
}

/** Day and time to the minute, always the same width: for lists of facts. */
export function stamp(iso: string | undefined): string {
  const date = new Date(iso ?? NaN)
  if (Number.isNaN(date.getTime())) return ''
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`
}
