import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { RunTreeCard } from './RunTreeCard'
import type { RunTree } from './runTree'

const run = (overrides: Partial<RunTree> = {}): RunTree => ({
  question: 'Choose a poster direction', phase: 'running', spent: 4200, sources: 0,
  branches: [
    { id: '1', title: 'Warm silhouettes', agent: 'Claude', state: 'running', spent: 1200, steps: [{ kind: 'search', text: 'Searching' }] },
    { id: '2', title: 'Autumn posters', agent: 'Codex', state: 'retrying', spent: 800, steps: [{ kind: 'read', text: 'Reading' }], note: 'Rate limited' },
  ], answer: [], ...overrides,
})

describe('run tree card', () => {
  afterEach(() => setStudioLocale('zh-CN'))

  it('keeps trouble on its own branch and opens a finished branch into its result', () => {
    setStudioLocale('en')
    const finished = run({ phase: 'done', branches: run().branches.map((branch, i) => i === 0 ? { ...branch, state: 'done', result: 'Use the coastal pine' } : branch) })
    render(<RunTreeCard run={finished} />)
    const rows = Array.from(document.querySelectorAll('ol > li'))
    expect(rows[0]).toHaveAttribute('data-state', 'done')
    expect(rows[1]).toHaveAttribute('data-state', 'retrying')
    expect(document.querySelector('[data-state="retrying"] .run-note')).toHaveAttribute('data-trouble', 'true')
    expect(screen.getByText('Use the coastal pine')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Warm silhouettes/ }))
    expect(screen.getByText('Searching')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Autumn posters/ })).toHaveAttribute('aria-expanded', 'true')
  })

  it('asks to stop once and says when the sample stopped', () => {
    setStudioLocale('en')
    const onStop = vi.fn()
    const { rerender } = render(<RunTreeCard run={run()} onStop={onStop} />)
    fireEvent.click(screen.getByRole('button', { name: /Stop/ }))
    expect(onStop).toHaveBeenCalledTimes(1)
    rerender(<RunTreeCard run={run({ phase: 'stopped' })} onStop={onStop} />)
    expect(screen.getByRole('status')).toHaveTextContent('Stopped')
    expect(screen.getByText('Stopped before an answer.')).toBeInTheDocument()
  })

  it('labels the run as sample data and reports missing tokens', () => {
    setStudioLocale('en')
    const { rerender } = render(<RunTreeCard run={run({ tokens: undefined })} />)
    expect(screen.getByText('not reported')).toBeInTheDocument()
    rerender(<RunTreeCard run={run({ tokens: 1200 })} />)
    expect(screen.getByText('1.2k')).toBeInTheDocument()
  })
})
