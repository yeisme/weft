import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { FixturePanel } from './FixturePanel'

afterEach(() => {
  cleanup()
  setStudioLocale('zh-CN')
  vi.restoreAllMocks()
})

describe('FixturePanel cross-locale sibling cases & BatchEvalModal', () => {
  it('renders sibling-locale fixtures on the same role and loads them on click', () => {
    const onLoad = vi.fn()

    render(
      <FixturePanel
        solutionKey={{ repo: 'official', package: 'image', id: 'head-core-bald-v1' }}
        roleName="main"
        locale="en"
        fixtures={{
          total: 2,
          cases: [
            {
              name: 'bald-zh-case-1',
              rel_path: 'fixtures/bald-zh-1.json',
              role: 'main',
              locale: 'zh-CN',
              variables: { subject_id: 'lin_01', lighting: 'north_window' },
            },
            {
              name: 'bald-zh-error-2',
              rel_path: 'fixtures/bald-zh-2.json',
              role: 'main',
              locale: 'zh-CN',
              variables: { subject_id: '' },
              expected_error: 'MISSING_SUBJECT',
            },
          ],
        }}
        onLoadCaseVars={onLoad}
      />,
    )

    const siblingBox = screen.getByTestId('sibling-fixtures-zh-CN')
    expect(siblingBox).toHaveTextContent('同角色其他语言用例 · zh-CN (2)')
    expect(siblingBox).toHaveTextContent('bald-zh-case-1')
    expect(siblingBox).toHaveTextContent('bald-zh-error-2')

    fireEvent.click(screen.getByText('bald-zh-case-1'))
    expect(onLoad).toHaveBeenCalledWith(
      { subject_id: 'lin_01', lighting: 'north_window' },
      'bald-zh-case-1',
    )
  })

  it('runs BatchEvalModal across role fixtures and classifies pass vs expected error', async () => {
    setStudioLocale('en')
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        variables?: Record<string, unknown>
      }
      if (body.variables?.subject_id === 'lin_01') {
        return new Response(
          JSON.stringify({ rendered: 'Portrait of lin_01 under overcast light.', ready: true }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          rendered: '',
          missing: ['subject_id'],
          issues: [{ code: 'MISSING_VAR', field: 'subject_id', message: 'Required' }],
          ready: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })

    render(
      <FixturePanel
        solutionKey={{ repo: 'official', package: 'image', id: 'head-core-bald-v1' }}
        roleName="main"
        locale="en"
        fixtures={{
          total: 2,
          cases: [
            {
              name: 'valid-zh-case',
              rel_path: 'fixtures/valid.json',
              role: 'main',
              locale: 'zh-CN',
              variables: { subject_id: 'lin_01' },
            },
            {
              name: 'negative-empty-subject',
              rel_path: 'fixtures/neg.json',
              role: 'main',
              locale: 'zh-CN',
              variables: {},
              expected_error: 'MISSING_VAR',
            },
          ],
        }}
        onLoadCaseVars={vi.fn()}
      />,
    )

    fireEvent.click(screen.getByTestId('open-batch-eval-btn'))

    await waitFor(() => {
      expect(screen.getByTestId('eval-row-valid-zh-case')).toHaveTextContent('Pass')
      expect(screen.getByTestId('eval-row-negative-empty-subject')).toHaveTextContent(
        'Expected Error Matched',
      )
    })
    expect(fetchSpy).toHaveBeenCalledTimes(2)
  })
})
