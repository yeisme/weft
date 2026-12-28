/** One day as the chart shows it. Days are those of the server (UTC), so that a day can be looked up in the library. */
export interface Day {
  date: string
  assets: number
  tasks: number
  docs: number
}

export const DAYS = 30
const ONE_DAY = 86_400_000

const iso = (time: number) => new Date(time).toISOString().slice(0, 10)

/** How often each day occurs in these times. */
export function countByDay(times: readonly (string | undefined)[]): Map<string, number> {
  const found = new Map<string, number>()
  for (const time of times) if (time) found.set(time.slice(0, 10), (found.get(time.slice(0, 10)) ?? 0) + 1)
  return found
}

/** The last thirty days up to the newest one the server knows, with nothing left out: a day without anything is a day too. */
export function lastDays(points: readonly { date: string; count: number }[], tasks: ReadonlyMap<string, number>, docs: ReadonlyMap<string, number>): Day[] {
  const assets = new Map(points.map((point) => [point.date.slice(0, 10), point.count]))
  const newest = Date.parse(`${[...assets.keys()].sort().at(-1) ?? iso(Date.now())}T00:00:00Z`)
  return Array.from({ length: DAYS }, (_, i) => {
    const date = iso(newest - (DAYS - 1 - i) * ONE_DAY)
    return { date, assets: assets.get(date) ?? 0, tasks: tasks.get(date) ?? 0, docs: docs.get(date) ?? 0 }
  })
}

/** How much came in: altogether, on how many days, on which day the most, and for how many days without a break up to now. */
export function sumDays(days: readonly Day[]) {
  const best = days.reduce((top, day) => (day.assets > top.assets ? day : top), days[0])
  let streak = 0
  while (streak < days.length && days[days.length - 1 - streak].assets > 0) streak += 1
  return {
    total: days.reduce((sum, day) => sum + day.assets, 0),
    active: days.filter((day) => day.assets > 0).length,
    week: days.slice(-7).reduce((sum, day) => sum + day.assets, 0),
    best,
    streak,
  }
}
