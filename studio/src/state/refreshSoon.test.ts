import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { refreshSoon } from './refreshSoon'

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

function counted() {
  const qc = new QueryClient()
  const asked = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue()
  const times = (key: string) => asked.mock.calls.filter(([filter]) => filter?.queryKey?.[0] === key).length
  return { qc, times }
}

it('asks at once, and once more for all that came shortly after', () => {
  const { qc, times } = counted()
  refreshSoon(qc, ['assets'])
  expect(times('assets')).toBe(1)
  for (let i = 0; i < 39; i++) refreshSoon(qc, ['assets'])
  refreshSoon(qc, ['folders'])
  expect([times('assets'), times('folders')]).toEqual([1, 1])
  vi.advanceTimersByTime(300)
  expect([times('assets'), times('folders')]).toEqual([2, 1])
  vi.advanceTimersByTime(60_000)
  expect(times('assets')).toBe(2)
  refreshSoon(qc, ['assets'])
  expect(times('assets')).toBe(3) // after a quiet while it asks at once again
})

it('pauses longer while an import goes on, and still ends with the last state', () => {
  const { qc, times } = counted()
  for (let i = 0; i < 600; i++) { refreshSoon(qc, ['assets']); vi.advanceTimersByTime(100) } // one file every 0.1 s for a minute
  const during = times('assets')
  expect(during).toBeGreaterThan(18)
  expect(during).toBeLessThan(28)
  vi.advanceTimersByTime(3_000)
  expect(times('assets')).toBe(during + 1)
})

it('keeps two pages apart', () => {
  const [one, other] = [counted(), counted()]
  refreshSoon(one.qc, ['assets'])
  refreshSoon(other.qc, ['assets'])
  expect([one.times('assets'), other.times('assets')]).toEqual([1, 1])
})
