import type { CreatorInsightsV2Response } from '../../api/endpoints/insights'

export type InsightsWindow = '7d' | '30d' | '90d' | 'all'

export function sliceVelocityByWindow(
  points: ReadonlyArray<{ date: string; count: number }>,
  windowSize: InsightsWindow,
): Array<{ date: string; count: number }> {
  if (windowSize === '7d') return points.slice(-7)
  if (windowSize === '30d') return points.slice(-30)
  if (windowSize === '90d') return points.slice(-90)
  return [...points]
}

function escapeCsvCell(val: string | number): string {
  const s = String(val)
  if (/[",\n\r]/.test(s)) {
    return `"${s.replaceAll('"', '""')}"`
  }
  return s
}

export function buildInsightsCsv(
  data: CreatorInsightsV2Response,
  windowSize: InsightsWindow,
): string {
  const rows: string[] = []
  rows.push('section,metric,value')
  rows.push(`kpi,window,${escapeCsvCell(windowSize)}`)
  rows.push(`kpi,total_assets,${escapeCsvCell(data.distribution.total_assets)}`)
  rows.push(`kpi,tagged_pct,${escapeCsvCell(data.distribution.tagged_pct)}`)
  rows.push(`kpi,active_projects,${escapeCsvCell(data.funnel.active_projects)}`)
  rows.push(`kpi,realized_projects,${escapeCsvCell(data.funnel.realized_projects)}`)
  if (data.studio_pulse) {
    rows.push(`pulse,tasks_total,${escapeCsvCell(data.studio_pulse.tasks_total)}`)
    rows.push(`pulse,tasks_done,${escapeCsvCell(data.studio_pulse.tasks_done)}`)
    rows.push(`pulse,canvas_nodes,${escapeCsvCell(data.studio_pulse.canvas_nodes)}`)
  }
  rows.push('')
  rows.push('date,ingested_count')
  const velocity = sliceVelocityByWindow(data.distribution.daily_velocity, windowSize)
  for (const pt of velocity) {
    rows.push(`${escapeCsvCell(pt.date)},${escapeCsvCell(pt.count)}`)
  }
  return `\uFEFF${rows.join('\n')}`
}

export function buildInsightsJson(
  data: CreatorInsightsV2Response,
  windowSize: InsightsWindow,
): string {
  const velocity = sliceVelocityByWindow(data.distribution.daily_velocity, windowSize)
  return JSON.stringify(
    {
      exported_at: new Date().toISOString(),
      window: windowSize,
      kpi: {
        total_assets: data.distribution.total_assets,
        tagged_pct: data.distribution.tagged_pct,
        active_projects: data.funnel.active_projects,
        realized_projects: data.funnel.realized_projects,
      },
      studio_pulse: data.studio_pulse ?? null,
      daily_velocity: velocity,
      funnel: data.funnel,
    },
    null,
    2,
  )
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
