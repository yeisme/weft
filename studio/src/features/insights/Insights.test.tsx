import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreatorInsightsV2Response } from '../../api/endpoints/insights'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { DaysChart } from './DaysChart'
import { countByDay, DAYS, lastDays, sumDays } from './insightsDays'
import { buildInsightsCsv, buildInsightsJson } from './insightsExport'
import { InsightsWork } from './InsightsWork'
import { RankedList } from './RankedList'
import { WeeklyGoal } from './WeeklyGoal'

const POINTS = [{ date: '2026-12-10', count: 4 }, { date: '2026-12-12', count: 9 }, { date: '2026-12-13', count: 2 }]
const none = new Map<string, number>()

beforeEach(() => {
  localStorage.clear()
  setStudioLocale('zh-CN')
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

describe('the last thirty days', () => {
  it('ends on the newest day the server knows and leaves none out', () => {
    const days = lastDays(POINTS, countByDay(['2026-12-12T08:00:00Z', '2026-12-12T21:00:00Z', undefined]), none)
    expect(days).toHaveLength(DAYS)
    expect(days[0].date).toBe('2026-11-14')
    expect(days.at(-1)).toEqual({ date: '2026-12-13', assets: 2, tasks: 0, docs: 0 })
    expect(days.at(-2)).toEqual({ date: '2026-12-12', assets: 9, tasks: 2, docs: 0 })
    expect(days.at(-3)!.assets).toBe(0)
    const sum = sumDays(days)
    expect(sum).toMatchObject({ total: 15, active: 3, week: 15, streak: 2 })
    expect(sum.best.date).toBe('2026-12-12')
  })

  it('says of each day what happened on it, to the arrow keys as well, and leads to what came in', () => {
    const onDay = vi.fn()
    render(<DaysChart days={lastDays(POINTS, countByDay(['2026-12-12T08:00:00Z']), none)} onDay={onDay} />)
    const best = screen.getByRole('button', { name: '12月12日，收了 9 个素材，做完 1 件任务' })
    expect(best).toHaveTextContent('9')
    // One stop for the Tab key: the last day. The arrows go on from there.
    expect(screen.getAllByRole('button').filter((day) => day.tabIndex === 0)).toEqual([screen.getByTestId('insights-day-2026-12-13')])
    screen.getByTestId('insights-day-2026-12-13').focus()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowLeft' })
    expect(best).toHaveFocus()
    fireEvent.click(best)
    expect(onDay).toHaveBeenCalledExactlyOnceWith('2026-12-12')
    // There is nothing to look at from an empty day.
    fireEvent.click(screen.getByTestId('insights-day-2026-12-11'))
    expect(onDay).toHaveBeenCalledTimes(1)
  })

  it('keeps the full month on a phone with a single scrubber and precise day controls', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const onDay = vi.fn()
    render(<DaysChart days={lastDays(POINTS, countByDay(['2026-12-12T08:00:00Z']), none)} onDay={onDay} />)
    const plot = screen.getByRole('slider', { name: '每天收进来的素材' })
    expect(plot.querySelectorAll('[data-testid^="insights-day-"]')).toHaveLength(30)
    expect(plot).toHaveAttribute('aria-valuenow', '30')
    fireEvent.focus(plot)
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(plot).toHaveAttribute('aria-valuetext', '12月12日，收了 9 个素材，做完 1 件任务')
    fireEvent.click(screen.getByRole('button', { name: '前一天' }))
    expect(plot).toHaveAttribute('aria-valuenow', '28')
    expect(screen.getByTestId('insights-open-day')).toBeDisabled()
    fireEvent.keyDown(plot, { key: 'Enter' })
    expect(onDay).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: '后一天' }))
    fireEvent.click(screen.getByTestId('insights-open-day'))
    expect(onDay).toHaveBeenCalledExactlyOnceWith('2026-12-12')
    fireEvent.keyDown(plot, { key: 'Home' })
    expect(plot).toHaveAttribute('aria-valuenow', '1')
    fireEvent.keyDown(plot, { key: 'End' })
    fireEvent.keyDown(plot, { key: ' ' })
    expect(onDay).toHaveBeenLastCalledWith('2026-12-13')
    fireEvent.keyDown(plot, { key: 'Escape' })
    expect(screen.queryByTestId('insights-open-day')).toBeNull()
  })

  it('opens the tapped day but lets a drag inspect several days without navigating', () => {
    setStudioLocale('en')
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
    const onDay = vi.fn()
    render(<DaysChart days={lastDays(POINTS, none, none)} onDay={onDay} />)
    const plot = screen.getByRole('slider', { name: 'Assets added each day' })
    vi.spyOn(plot, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 300, 140))
    fireEvent.pointerDown(plot, { clientX: 15, pointerId: 3 })
    fireEvent.pointerMove(plot, { clientX: 295, pointerId: 3 })
    fireEvent.pointerUp(plot, { clientX: 295, pointerId: 3 })
    fireEvent.click(plot, { detail: 1, clientX: 295 })
    expect(plot).toHaveAttribute('aria-valuetext', 'Dec 12: 9 assets added')
    expect(onDay).not.toHaveBeenCalled()
    fireEvent.pointerDown(plot, { clientX: 305, pointerId: 4 })
    fireEvent.pointerUp(plot, { clientX: 305, pointerId: 4 })
    fireEvent.click(plot, { detail: 1, clientX: 305 })
    expect(onDay).toHaveBeenCalledExactlyOnceWith('2026-12-13')
  })
})

it('draws how much there is of each thing as a share of the most', () => {
  const onPick = vi.fn()
  render(<RankedList title="用得最多" testId="tags" empty="还没有标签" onPick={onPick} items={[{ id: 'design', name: 'design', count: 10 }, { id: 'craft', name: 'craft', count: 5 }]} />)
  expect(screen.getByTestId('tags-craft').querySelector('i')).toHaveStyle({ width: '50%' })
  fireEvent.click(screen.getByTestId('tags-craft'))
  expect(onPick).toHaveBeenCalledWith('craft')
  cleanup()
  render(<RankedList items={[]} empty="还没有标签" />)
  expect(screen.getByText('还没有标签')).toBeInTheDocument()
})

it('keeps the goal of the week and says how far it is', () => {
  render(<WeeklyGoal week={9} streak={3} />)
  expect(screen.getByTestId('insights-goal')).toHaveTextContent('最近 7 天收了 9 个，还差 1 个。连着 3 天都有。')
  fireEvent.click(screen.getByTestId('insights-goal-less'))
  expect(screen.getByTestId('insights-goal')).toHaveTextContent('已经够了')
  cleanup()
  render(<WeeklyGoal week={0} streak={0} />)
  expect(screen.getByTestId('insights-goal-target')).toHaveTextContent('9')
})

it('writes the numbers and the days into a table and into data', () => {
  const data = {
    distribution: { total_assets: 42, tagged_pct: 90, daily_velocity: POINTS },
    funnel: { active_projects: 3, realized_projects: 1, stages: [], next_actions: [] },
  } as unknown as CreatorInsightsV2Response
  const csv = buildInsightsCsv(data)
  expect(csv.startsWith('\uFEFFsection,metric,value\n')).toBe(true)
  expect(csv).toContain('kpi,total_assets,42')
  expect(csv).toContain('2026-12-12,9')
  expect(JSON.parse(buildInsightsJson(data))).toMatchObject({ kpi: { total_assets: 42 }, studio_pulse: null, daily_velocity: POINTS })
})

describe('what is under way', () => {
  const doc = { id: 'prj_1', title: 'Warm Paper UI Kit', stage: 'building', updated_at: '2026-12-10T00:00:00Z' } as CreatorProjectDTO
  const task = { id: 'tsk_1', title: 'Refine typography rhythm', status: 'in_progress', updated_at: '2026-12-10T00:00:00Z' } as TaskDTO
  const Where = () => <output data-testid="where">{useLocation().pathname + useLocation().search}</output>

  it('lists documents and tasks with their state in words, and opens them', () => {
    useUIStore.setState({ agentContextPrompt: null })
    render(<MemoryRouter><InsightsWork docs={[doc, { ...doc, id: 'prj_2', title: 'Shipped', stage: 'monetized' }]} tasks={[task, { ...task, id: 'tsk_2', title: 'Old', status: 'done' }]} /><Where /></MemoryRouter>)
    const docs = screen.getByTestId('insights-docs')
    expect(docs).toHaveTextContent('Warm Paper UI Kit实现中')
    expect(docs).not.toHaveTextContent('building')
    expect(screen.queryByText('Shipped')).not.toBeInTheDocument()
    expect(screen.queryByText('Old')).not.toBeInTheDocument()

    fireEvent.click(within(docs).getByRole('button', { name: '让 Agent 看看「Warm Paper UI Kit」' }))
    expect(useUIStore.getState().agentContextPrompt).toContain('weft://project/prj_1')
    fireEvent.click(screen.getByTestId('insights-task-tsk_1'))
    expect(screen.getByTestId('where')).toHaveTextContent('/tasks?task=tsk_1')
    fireEvent.click(screen.getByTestId('insights-project-prj_1'))
    expect(screen.getByTestId('where').textContent).toMatch(/^\/build.*prj_1$/)
  })
})
