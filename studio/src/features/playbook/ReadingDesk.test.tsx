import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as api from '../../api/endpoints/playbook'
import * as projects from '../../api/endpoints/projects'
import type { CreatorProjectDTO, ListProjectsResponse } from '../../api/types.gen'
import { setStudioLocale } from '../../i18n'
import { useUIStore } from '../../state/ui'
import { useUndoStore } from '../../state/undoStore'
import { PlaybookRail } from '../../app/rail/PlaybookRail'
import { PlaybookPromptSection } from '../ai/PlaybookPromptSection'
import { PlaybookPage } from './PlaybookPage'

vi.mock('../../api/endpoints/playbook', async (original) => ({
  ...(await original<typeof api>()),
  listPatternCards: vi.fn(),
  listPromptRecipes: vi.fn(),
  listDistillInbox: vi.fn(),
  renderPromptRecipe: vi.fn(),
  deletePromptRecipe: vi.fn(),
  restorePromptRecipe: vi.fn(),
  createPromptRecipe: vi.fn(),
  resetPromptRecipe: vi.fn(),
  updatePromptRecipe: vi.fn(),
  getPromptRecipe: vi.fn(),
}))
vi.mock('../../api/endpoints/projects', async (original) => ({
  ...(await original<typeof projects>()),
  listProjects: vi.fn(async () => ({ items: [] })),
  updateProject: vi.fn(),
}))
const cards: api.PromptRecipeDTO[] = Array.from({ length: 12 }, (_, i) => ({
  id: 'id' + i,
  slug: 'card-' + i,
  title: 'Prompt ' + i,
  summary: 'Summary ' + i,
  category: 'synthesis',
  template_body: i === 1 ? 'Plain' : 'Draw {{style}} and {{style}}',
  variables: i === 1 ? [] : [{ name: 'style', default: 'ink' }],
  target_surface: 'prototype',
  source_kind: 'manual',
  rating: 4,
  use_count: i,
  tags: ['style:ink'],
  visibility: 'private',
  created_at: '',
  updated_at: '',
}))
function Location() {
  const loc = useLocation()
  const go = useNavigate()
  return (
    <>
      <output data-testid="url">{loc.pathname + loc.search}</output>
      <button onClick={() => go(-1)}>History back</button>
      <button onClick={() => go(1)}>History forward</button>
    </>
  )
}
function mount(url = '/playbook?drawer=prompts', panel?: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        {panel ?? <><PlaybookRail /><PlaybookPage /></>}
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
beforeEach(() => {
  setStudioLocale('en')
  vi.mocked(api.listPatternCards).mockResolvedValue({ items: [], total: 0 })
  vi.mocked(api.listDistillInbox).mockResolvedValue({ items: [], total: 0 })
  vi.mocked(api.listPromptRecipes).mockImplementation(async (params) => {
    const items = cards.filter((c) => c.title.includes(params?.q ?? ''))
    return { items, total: items.length }
  })
  vi.mocked(api.renderPromptRecipe).mockImplementation(async (id, v) => ({
    recipe_id: id,
    rendered: id === 'id1' ? 'Plain' : 'Draw ' + v.style + ' and ' + v.style,
    used_vars: v,
    use_count: 1,
  }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  useUndoStore.getState().clear()
  useUIStore.setState({ agentContextPrompt: null, floatingComposerOpen: false })
})

it('opens, fills and sends by keyboard, counts one use and reopens the address', async () => {
  const user = userEvent.setup()
  const page = mount('/playbook')
  await screen.findByTestId('pb-new-pattern-btn')
  for (let i = 0; i < 2; i++) await user.tab()
  expect(screen.getByTestId('pb-rail-prompts')).toHaveFocus()
  await user.keyboard('{Enter}')
  const link = await screen.findByTestId('pb-render-open-card-0')
  act(() => (document.activeElement as HTMLElement).blur())
  await user.keyboard('j')
  expect(link).toHaveFocus()
  await user.keyboard('{Enter}')
  const fields = await screen.findAllByLabelText('style')
  expect(screen.getByTestId('pb-rendered-output')).toHaveTextContent('Draw ink and ink')
  await waitFor(() => expect(document.getElementById('pb-sheet')).toHaveFocus())
  await user.keyboard('{Enter}')
  expect(fields[0]).toHaveFocus()
  await user.keyboard('pencil')
  expect(fields[1]).toHaveValue('pencil')
  expect(screen.getByTestId('pb-rendered-output')).toHaveTextContent('Draw pencil and pencil')
  // What was typed is marked in the finished prompt.
  expect(screen.getByTestId('pb-rendered-output').querySelectorAll('mark')).toHaveLength(2)
  expect(api.renderPromptRecipe).not.toHaveBeenCalled()
  await user.keyboard('{Meta>}{Enter}{/Meta}')
  await waitFor(() => expect(useUIStore.getState().agentContextPrompt).toBe('Draw pencil and pencil'))
  expect(api.renderPromptRecipe).toHaveBeenCalledTimes(1)
  expect(useUIStore.getState().floatingComposerOpen).toBe(true)
  const url = screen.getByTestId('url').textContent!
  expect(url).toContain('item=card-0')
  page.unmount()
  mount(url)
  expect(await screen.findByRole('heading', { name: /Prompt 0/, level: 1 })).toBeInTheDocument()
})
it('replaces a neighbour, restores focus, and preserves filters', async () => {
  mount('/playbook?drawer=prompts&ns=style&q=Prompt')
  fireEvent.click(await screen.findByTestId('pb-render-open-card-0'))
  fireEvent.keyDown(document.body, { key: 'ArrowRight' })
  expect(screen.getByTestId('url')).toHaveTextContent('ns=style&q=Prompt&item=card-1')
  fireEvent.click(screen.getByText('History back'))
  await waitFor(() => expect(screen.getByTestId('pb-render-open-card-1')).toHaveFocus())
  fireEvent.click(screen.getByText('History forward'))
  await screen.findByRole('heading', { name: /Prompt 1/, level: 1 })
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(screen.getByTestId('pb-render-open-card-1')).toHaveFocus()
  fireEvent.keyDown(document.body, { key: '/' })
  expect(screen.getByTestId('pb-search-input')).toHaveFocus()
})
it('puts the finished prompt at the end of a document', async () => {
  const doc = { id: 'd1', title: 'Launch notes', updated_at: '2026-12-01' } as CreatorProjectDTO
  vi.mocked(projects.listProjects).mockResolvedValue({ items: [doc] } as ListProjectsResponse)
  vi.mocked(projects.updateProject).mockResolvedValue(doc)
  mount('/playbook?drawer=prompts&item=card-0')
  fireEvent.change((await screen.findAllByLabelText('style'))[0], { target: { value: 'chalk' } })
  fireEvent.click(await screen.findByTestId('pb-to-document'))
  fireEvent.click(await screen.findByRole('option', { name: 'Launch notes' }))
  await waitFor(() =>
    expect(projects.updateProject).toHaveBeenCalledWith('d1', { append_markdown: 'Draw chalk and chalk' }),
  )
  const said = useUIStore.getState().toasts.at(-1)!
  expect(said.title).toContain('Launch notes')
  act(() => said.action!.run())
  expect(screen.getByTestId('url')).toHaveTextContent('/build/d1')
})
it('shows a notice and the list for a missing address', async () => {
  vi.mocked(api.getPromptRecipe).mockRejectedValue({ status: 404 })
  mount('/playbook?drawer=prompts&item=gone')
  await screen.findByText(/Card not found/)
  expect(screen.getByTestId('pb-render-open-card-0')).toBeInTheDocument()
})
it('asks about dirty edits, saves all text with the keyboard and undoes the edit', async () => {
  vi.mocked(api.updatePromptRecipe).mockResolvedValue({ ...cards[0], title: 'Changed' })
  mount('/playbook?drawer=prompts&item=card-0')
  await screen.findByTestId('pb-rendered-output')
  fireEvent.keyDown(document.body, { key: 'e' })
  const input = screen.getByTestId('pb-prompt-title-input')
  fireEvent.change(input, { target: { value: 'Changed' } })
  fireEvent.keyDown(input, { key: 'Escape' })
  const modal = await screen.findByRole('dialog')
  fireEvent.click(within(modal).getByText('Cancel'))
  fireEvent.keyDown(input, { key: 's', metaKey: true })
  const undo = await screen.findByRole('button', { name: 'Undo' })
  expect(api.updatePromptRecipe).toHaveBeenCalledWith(
    'id0',
    expect.objectContaining({
      title: 'Changed',
      summary: cards[0].summary,
      template_body: cards[0].template_body,
    }),
  )
  fireEvent.click(undo)
  await waitFor(() =>
    expect(api.updatePromptRecipe).toHaveBeenLastCalledWith(
      'id0',
      expect.objectContaining({ title: 'Prompt 0' }),
    ),
  )
})
it('closes on deletion and restores the same card via the toast', async () => {
  vi.mocked(api.deletePromptRecipe).mockResolvedValue({ deleted: true })
  vi.mocked(api.restorePromptRecipe).mockResolvedValue(cards[0])
  mount('/playbook?drawer=prompts&item=card-0')
  fireEvent.click(await screen.findByTestId('page-title-menu'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  expect(screen.getByTestId('url')).not.toHaveTextContent('item=')
  await waitFor(() => expect(api.restorePromptRecipe).toHaveBeenCalledWith('id0'))
})
it('orders all twelve prompts, searches the server, and inserts on Enter in the last field', async () => {
  const select = vi.fn()
  mount(undefined, <PlaybookPromptSection open onSelect={select} />)
  await screen.findByTestId('prompt-playbook-card-0')
  expect(screen.getAllByTestId(/^prompt-playbook-/)[0]).toHaveTextContent('Prompt 11')
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Prompt 0' } })
  await screen.findByTestId('prompt-playbook-card-0')
  expect(api.listPromptRecipes).toHaveBeenLastCalledWith({ locale: 'en', q: 'Prompt 0' }, expect.anything())
  fireEvent.click(screen.getByTestId('prompt-playbook-card-0'))
  expect(select).not.toHaveBeenCalled()
  const input = screen.getByLabelText('style')
  fireEvent.change(input, { target: { value: 'chalk' } })
  fireEvent.keyDown(input, { key: 'Enter' })
  await waitFor(() => expect(select).toHaveBeenCalledWith('Draw chalk and chalk'))
  expect(api.renderPromptRecipe).toHaveBeenCalledTimes(1)
})
it('inserts a plain prompt immediately', async () => {
  const select = vi.fn()
  mount(undefined, <PlaybookPromptSection open onSelect={select} />)
  fireEvent.click(await screen.findByTestId('prompt-playbook-card-1'))
  await waitFor(() => expect(select).toHaveBeenCalledWith('Plain'))
})
it('shows every step, check and state at once, and keeps the snippet sandboxed', async () => {
  const item: api.PatternCardDTO = {
    id: 'p',
    slug: 'all',
    title: 'Pattern',
    summary: 'All states',
    rating: 5,
    use_count: 0,
    tags: [],
    visibility: 'private',
    created_at: '',
    updated_at: '',
    user_flow: Array.from({ length: 7 }, (_, i) => 'Step ' + (i + 1)),
    states_matrix: {
      error: 'Failed',
      empty: 'Start',
      default: 'Ready',
      loading: 'Wait',
      offline: 'Disconnected',
    },
    layout_notes_md: '**Layout notes**',
    snippet_html: '<p>Preview</p>',
    acceptance: Array.from({ length: 5 }, (_, i) => 'Check ' + (i + 1)),
    source_asset_ids: ['a'],
  }
  vi.mocked(api.listPatternCards).mockResolvedValue({ items: [item], total: 1 })
  mount('/playbook?item=all')
  expect(await screen.findByText('Step 7')).toBeInTheDocument()
  expect(screen.getByText('Check 5')).toBeInTheDocument()
  const states = screen.getByLabelText('States')
  expect(within(states).getAllByRole('term').map((state) => state.textContent)).toEqual(['Default', 'Empty', 'Loading', 'Error', 'offline'])
  expect(states).toHaveTextContent('Disconnected')
  expect(screen.getByTestId('weft-html-preview-frame')).toHaveAttribute('sandbox', 'allow-scripts')
  fireEvent.click(screen.getByRole('button', { name: 'Show the code' }))
  expect(screen.getByText('<p>Preview</p>')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'References a' })).toHaveAttribute('href', '/library?asset=a')
})

it('creates a card in the sheet and opens the saved address', async () => {
  const saved = { ...cards[1], id: 'created', slug: 'created', title: 'Created' }
  vi.mocked(api.createPromptRecipe).mockResolvedValue(saved)
  vi.mocked(api.getPromptRecipe).mockResolvedValue(saved)
  mount()
  fireEvent.click(await screen.findByTestId('pb-new-prompt-btn'))
  fireEvent.change(screen.getByTestId('pb-prompt-title-input'), { target: { value: 'Created' } })
  fireEvent.change(screen.getByTestId('pb-prompt-body-input'), { target: { value: 'Plain' } })
  fireEvent.keyDown(document.body, { key: 'Enter', metaKey: true })
  await screen.findByRole('heading', { level: 1, name: /Created/ })
  expect(screen.getByTestId('url')).toHaveTextContent('item=created')
  expect(api.createPromptRecipe).toHaveBeenCalledWith(
    expect.objectContaining({ title: 'Created', template_body: 'Plain' }),
  )
})

it('resets an edited built-in and can write the previous version back', async () => {
  const card = { ...cards[0], builtin: true, modified: true }
  vi.mocked(api.listPromptRecipes).mockResolvedValue({ items: [card], total: 1 })
  vi.mocked(api.resetPromptRecipe).mockResolvedValue({ ...card, modified: false })
  mount('/playbook?drawer=prompts&item=card-0')
  fireEvent.click(await screen.findByTestId('page-title-menu'))
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Reset to original' }))
  fireEvent.click(await screen.findByRole('button', { name: 'Undo' }))
  expect(api.resetPromptRecipe).toHaveBeenCalledWith(card.id)
  await waitFor(() =>
    expect(api.updatePromptRecipe).toHaveBeenCalledWith(
      card.id,
      expect.objectContaining({ title: card.title, variables: card.variables }),
    ),
  )
})
