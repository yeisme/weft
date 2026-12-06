import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { setStudioLocale } from '../../i18n'
import {
  applySensitivityPolicy,
  buildContractInputSetCommand,
  createEmptyInputDraft,
  isLegalInputType,
  LEGAL_INPUT_TYPES,
  validateInputDraft,
} from './contractHelpers'
import { ContractPanel } from './ContractPanel'
import { FixturePanel } from './FixturePanel'

describe('ContractPanel & contractHelpers', () => {
  beforeEach(() => {
    setStudioLocale('en')
  })

  afterEach(() => {
    cleanup()
    setStudioLocale('zh-CN')
    vi.restoreAllMocks()
  })

  it('strictly restricts types to the 5 legal promptrepo types', () => {
    expect(LEGAL_INPUT_TYPES).toEqual(['string', 'integer', 'number', 'boolean', 'enum'])
    expect(isLegalInputType('string')).toBe(true)
    expect(isLegalInputType('enum')).toBe(true)
    expect(isLegalInputType('json_object')).toBe(false)
    expect(isLegalInputType('asset_ref')).toBe(false)

    const illegal = {
      ...createEmptyInputDraft('payload'),
      type: 'json_object' as unknown as 'string',
    }
    const check = validateInputDraft(illegal)
    expect(check.valid).toBe(false)
    expect(check.errors.some((e) => e.includes('Illegal type'))).toBe(true)
  })

  it('enforces sensitive-field guard clearing and rejecting default, examples, and enum', () => {
    const publicEnum = {
      ...createEmptyInputDraft('api_secret'),
      type: 'enum' as const,
      defaultText: 'abc',
      examplesText: 'ex1, ex2',
      enumText: 'a, b',
    }

    // Direct validation rejects sensitive input carrying default/examples/enum
    const invalidSensitive = validateInputDraft({
      ...publicEnum,
      sensitivity: 'sensitive',
    })
    expect(invalidSensitive.valid).toBe(false)
    expect(invalidSensitive.errors.length).toBeGreaterThanOrEqual(3)

    // Policy normalizer clears default/examples/enum and downgrades enum type to string
    const sanitized = applySensitivityPolicy(publicEnum, 'sensitive')
    expect(sanitized.type).toBe('string')
    expect(sanitized.defaultText).toBe('')
    expect(sanitized.examplesText).toBe('')
    expect(sanitized.enumText).toBe('')
    expect(validateInputDraft(sanitized).valid).toBe(true)

    const cmd = buildContractInputSetCommand('main', 'en', sanitized)
    expect(cmd.args?.sensitivity).toBe('sensitive')
    expect(cmd.args?.default).toBeUndefined()
    expect(cmd.args?.examples).toBeUndefined()
    expect(cmd.args?.enum).toBeUndefined()
  })

  it('disables default/examples/enum when sensitive is chosen and previews dry-run argv before apply', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          dry_run: true,
          argv_preview: [
            [
              'template-registry',
              'contract',
              'input',
              'set',
              '--role',
              'main',
              '--locale',
              'en',
              '--name',
              'user_token',
              '--type',
              'string',
              '--sensitivity',
              'sensitive',
            ],
          ],
          applied: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )

    render(
      <ContractPanel
        solutionKey={{ repo: 'official', package: 'image', id: 'demo-beta' }}
        solutionEtag='"rev:abc"'
        roleName="main"
        locale="en"
        contract={{
          role: 'main',
          locale: 'en',
          inputs: [],
          digest_fresh: true,
        }}
        onApplied={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: /add input/i }))
    await user.type(screen.getByLabelText('Input name'), 'user_token')
    await user.click(screen.getByRole('combobox', { name: 'Input sensitivity' }))
    await user.click(screen.getByRole('option', { name: /sensitive/i }))

    expect(screen.getByLabelText('Default value')).toBeDisabled()
    expect(screen.getByLabelText('Examples')).toBeDisabled()
    expect(screen.getByLabelText('Enum values')).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /stage command/i }))
    await user.click(screen.getByRole('button', { name: /dry-run argv/i }))

    await waitFor(() => {
      expect(screen.getByText(/template-registry contract input set/i)).toBeInTheDocument()
    })
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(fetchSpy.mock.calls[0][0]).toBe(
      '/api/v1/repos/official/solutions/image/demo-beta:apply',
    )
  })

  it('dispatches fixture_validate and tutorial_validate jobs with canonical id param', async () => {
    const user = userEvent.setup()
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            id: 'job_1',
            kind: 'fixture_validate',
            repo_id: 'official',
            state: 'queued',
            progress: 0,
            created_at: new Date().toISOString(),
          }),
          { status: 202, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    render(
      <FixturePanel
        solutionKey={{ repo: 'official', package: 'image', id: 'demo-beta' }}
        roleName="main"
        locale="en"
        fixtures={{ total: 0, cases: [] }}
        tutorials={[{ id: 'tut-1', rel_path: 'tutorials/tut-1.json', locale: 'en', stale: false }]}
        onLoadCaseVars={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: /run validation/i }))
    await user.click(screen.getByRole('button', { name: /validate tutorials/i }))

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchSpy.mock.calls[0][1]?.body))).toEqual({
      kind: 'fixture_validate',
      params: { package: 'image', id: 'demo-beta', role: 'main', locale: 'en' },
    })
    expect(JSON.parse(String(fetchSpy.mock.calls[1][1]?.body))).toEqual({
      kind: 'tutorial_validate',
      params: { package: 'image', id: 'demo-beta', role: 'main', locale: 'en' },
    })
  })
})
