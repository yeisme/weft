export interface LrcLine {
  timeSec: number
  text: string
  subText?: string
}

const LRC_TIME_RE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g

export function parseLrcLyrics(raw: string): LrcLine[] {
  if (!raw || !raw.trim()) return []
  const lines: LrcLine[] = []
  for (const rawLine of raw.replace(/\r\n/g, '\n').split('\n')) {
    const timestamps: number[] = []
    let match: RegExpExecArray | null
    LRC_TIME_RE.lastIndex = 0
    while ((match = LRC_TIME_RE.exec(rawLine)) !== null) {
      const min = Number(match[1])
      const sec = Number(match[2])
      const fracRaw = match[3] ?? ''
      const frac = fracRaw ? Number(fracRaw.padEnd(3, '0')) / 1000 : 0
      timestamps.push(min * 60 + sec + frac)
    }
    const cleanText = rawLine.replace(LRC_TIME_RE, '').trim()
    if (!cleanText || timestamps.length === 0) continue
    const [primary, secondary] = cleanText.split(' / ').map((s) => s.trim())
    for (const timeSec of timestamps) {
      lines.push({
        timeSec,
        text: primary || cleanText,
        ...(secondary ? { subText: secondary } : {}),
      })
    }
  }
  lines.sort((a, b) => a.timeSec - b.timeSec)
  return lines
}

export function findActiveLrcIndex(lines: LrcLine[], currentTimeSec: number): number {
  if (lines.length === 0) return -1
  let active = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].timeSec <= currentTimeSec + 0.12) active = i
    else break
  }
  return active
}
