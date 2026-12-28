import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { AGENT_MENTION_QUERY_KEY } from '../agentMentionData'
import { AgentThreadView } from '../AgentThreadView'
import { fakeDaemon, mount, resetAgent, Sheet, type Call } from './agentTestKit'

beforeEach(() => resetAgent())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const surfaces = [
  ['the box over the page', Sheet, 'floating-agent-input', 'floating-agent-bar'],
  ['the docked conversation', () => <AgentThreadView />, 'drawer-thread-input', 'agent-thread-view'],
] as const

const answers = ({ method, path }: Call) => {
  if (path === '/api/v1/skills') return { items: [{ id: 'sk', slug: 'auto-tagger', name: 'Auto-Tagger', description: 'Tag assets', builtin: true, enabled: true }] }
  if (method === 'POST' && path === '/api/v1/agent/sessions') return { id: 's', status: 'idle' }
  if (path.endsWith(':prompt')) return { session: { id: 's', status: 'completed' }, status: 'completed' }
}

function library() {
  const qc = createStudioQueryClient()
  qc.setQueryData(AGENT_MENTION_QUERY_KEY, [
    { kind: 'asset', id: 'a1', title: 'Poster' },
    { kind: 'asset', id: 'a2', title: 'Flyer' },
    { kind: 'project', id: 'p1', title: 'Launch plan' },
  ])
  return qc
}

const list = () => screen.queryByTestId('agent-mention-popover')
const options = () => within(screen.getByRole('listbox')).getAllByRole('option')
/** The row the keyboard is on, by the two ways it is told: to the eye and to a screen reader. */
function expectOn(input: HTMLElement, index: number) {
  const rows = options()
  expect(rows.map((row) => row.getAttribute('aria-selected'))).toEqual(rows.map((_, i) => String(i === index)))
  expect(input).toHaveAttribute('aria-activedescendant', rows[index].id)
}

describe.each(surfaces)('the lists for @ and / (%s)', (_name, Surface, inputId, aroundId) => {
  const input = () => screen.getByTestId(inputId)
  const write = (words: string) => fireEvent.change(input(), { target: { value: words } })
  const press = (key: string) => fireEvent.keyDown(input(), { key })
  const focus = () => act(() => input().focus())

  it('open above the words, move with the arrows, and Return picks instead of sending', async () => {
    const daemon = fakeDaemon(answers)
    mount(<Surface />, { qc: library() })
    focus()
    write('See @')
    expect(list()).toHaveAttribute('data-mode', 'mention')
    // Part of the box, not a window floating over the page.
    expect(screen.getByTestId(aroundId)).toContainElement(list())
    // Words that could be sent wait while there is a choice to make.
    expect(screen.getByTestId('agent-send')).toBeDisabled()
    const count = options().length
    expect(count).toBe(3)
    expectOn(input(), 0)
    press('ArrowDown')
    expectOn(input(), 1)
    press('ArrowUp')
    expectOn(input(), 0)
    press('ArrowUp')
    expectOn(input(), count - 1)
    press('ArrowDown')
    expectOn(input(), 0)
    press('ArrowDown')
    press('Enter')
    expect(list()).toBeNull()
    expect(input()).toHaveValue('See @Flyer ')
    expect(screen.getByTestId('agent-send')).toBeEnabled()
    expect(daemon.sent(':prompt')).toEqual([])
  })

  it('close on Escape or a press elsewhere, and open again', async () => {
    fakeDaemon(answers)
    useUIStore.setState({ agentPanel: 'thread' })
    mount(<Surface />, { qc: library() })
    focus()
    write('@')
    press('Escape')
    expect(list()).toBeNull()
    expect(input()).toHaveValue('@')
    expect(input()).toHaveFocus()
    // The Escape was for the list alone: the conversation is still there.
    expect(screen.getByTestId('thread-scroll')).toBeInTheDocument()

    // From the menu beside the box, without writing a second "@".
    fireEvent.click(screen.getByRole('button', { name: 'Add something' }))
    fireEvent.click(screen.getByRole('button', { name: /^Something from the library/ }))
    expect(await screen.findByRole('listbox')).toBeInTheDocument()
    expect(input()).toHaveValue('@')

    fireEvent.mouseDown(document.body)
    expect(list()).toBeNull()
    act(() => input().blur())
    focus()
    expect(await screen.findByRole('listbox')).toBeInTheDocument()

    press('Escape')
    write('@Po')
    expect(options()).toHaveLength(1)

    // Into an empty box the menu writes the sign itself.
    for (const [row, sign, mode] of [[/^Something from the library/, '@', 'mention'], [/^Skills and commands/, '/', 'slash']] as const) {
      write('')
      fireEvent.click(screen.getByRole('button', { name: 'Add something' }))
      fireEvent.click(screen.getByRole('button', { name: row }))
      await waitFor(() => expect(list()).toHaveAttribute('data-mode', mode))
      expect(input()).toHaveValue(sign)
    }
  })

  it('pick a skill and an asset that then go along with the message', async () => {
    const daemon = fakeDaemon(answers)
    mount(<Surface />, { qc: library() })
    focus()
    write('/')
    await screen.findByTestId('agent-slash-option-tag')
    expect(list()).toHaveAttribute('data-mode', 'slash')
    expectOn(input(), 0)
    press('ArrowDown')
    expectOn(input(), 1)

    write('/tag')
    expect(options()[0]).toBe(screen.getByTestId('agent-slash-option-tag'))
    press('Enter')
    expect(list()).toBeNull()
    expect(screen.getByTestId('agent-pieces')).toHaveTextContent('/auto-tagger')
    // Into an empty box a skill brings its own words along.
    expect(input()).toHaveValue('Suggest clean, normalized tags for the current selection.')
    expect(daemon.sent(':prompt')).toEqual([])

    write('Label @Po')
    press('Enter')
    expect(input()).toHaveValue('Label @Poster ')
    press('Enter')
    await waitFor(() => expect(daemon.sent(':prompt')).toHaveLength(1))
    // Sending shows the conversation.
    expect(await screen.findByTestId('thread-scroll')).toBeInTheDocument()
    expect(daemon.sent(':prompt')[0].body).toMatchObject({ skill_slug: 'auto-tagger', asset_ids: ['a1'], prompt: 'Label @[Poster](weft://asset/a1)' })
  })
})
