import type { CreatorInsightsV2Response } from '../../api/endpoints/insights'

const cell = (value: string | number) => (/[",\n\r]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value))

/** The numbers of the page and what came in on each of the last thirty days, for a table. */
export function buildInsightsCsv(data: CreatorInsightsV2Response): string {
  const { distribution, funnel, studio_pulse: pulse } = data
  const facts: [string, string, string | number][] = [
    ['kpi', 'total_assets', distribution.total_assets],
    ['kpi', 'tagged_pct', distribution.tagged_pct],
    ['kpi', 'active_projects', funnel.active_projects],
    ['kpi', 'realized_projects', funnel.realized_projects],
    ...(pulse ? [['pulse', 'tasks_total', pulse.tasks_total], ['pulse', 'tasks_done', pulse.tasks_done], ['pulse', 'canvas_nodes', pulse.canvas_nodes]] as [string, string, number][] : []),
  ]
  const rows = [['section', 'metric', 'value'], ...facts, [], ['date', 'ingested_count'], ...distribution.daily_velocity.map((day) => [day.date, day.count])]
  return `\uFEFF${rows.map((row) => row.map(cell).join(',')).join('\n')}`
}

export function buildInsightsJson(data: CreatorInsightsV2Response): string {
  const { distribution, funnel, studio_pulse } = data
  return JSON.stringify({
    exported_at: new Date().toISOString(),
    kpi: { total_assets: distribution.total_assets, tagged_pct: distribution.tagged_pct, active_projects: funnel.active_projects, realized_projects: funnel.realized_projects },
    studio_pulse: studio_pulse ?? null,
    daily_velocity: distribution.daily_velocity,
    funnel,
  }, null, 2)
}

export function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
