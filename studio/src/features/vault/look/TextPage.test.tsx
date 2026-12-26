import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { TextPage, type TextPageProps } from './TextPage'

/** The page over a file with these words in it. */
function page(text: string, props: Partial<TextPageProps> = {}) {
  const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(text))
  render(
    <QueryClientProvider client={new QueryClient()}>
      <TextPage src="/file" title="Tide notes" {...props} />
    </QueryClientProvider>,
  )
  return fetched
}

const sheet = () => screen.getByTestId('media-stage-document')
const headings = () => within(sheet()).queryAllByRole('heading', { level: 1 }).map((h) => h.textContent)
const lines = () => Array.from(sheet().querySelectorAll('[data-line]')).map((line) => [line.getAttribute('data-line'), line.textContent])
const cells = (role: 'columnheader' | 'cell') => screen.getAllByRole(role).map((cell) => cell.textContent)

beforeEach(() => setStudioLocale('en'))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('a note', () => {
  it('is set as a page, under the name of the file when it brings no heading along', async () => {
    page('Low water at **six**.\n\n- nets\n- floats', { mime: 'text/markdown' })
    await within(sheet()).findByText('six')
    expect(headings()).toEqual(['Tide notes'])
    expect(within(sheet()).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['nets', 'floats'])
    expect(lines()).toEqual([])
  })

  it('keeps its own heading and gets no second one', async () => {
    page('# Harbour\n\nLow water.', { mime: 'text/markdown' })
    await within(sheet()).findByText('Low water.')
    expect(headings()).toEqual(['Harbour'])
  })

  it('goes to what is referred to in it', async () => {
    const goTo = vi.fn()
    page('See weft://asset/ast_lake for the colour.', { mime: 'text/markdown', onAssetClick: goTo })
    fireEvent.click(await screen.findByTestId('weft-asset-chip-ast_lake'))
    expect(goTo).toHaveBeenCalledWith('ast_lake')
  })

  it('in plain text stands as it was typed, without line numbers', async () => {
    page('first\n   indented\n\n# not a heading', { mime: 'text/plain' })
    await waitFor(() => expect(sheet().querySelector('pre')?.textContent).toBe('first\n   indented\n\n# not a heading'))
    expect(headings()).toEqual([])
    expect(lines()).toEqual([])
  })
})

describe('code', () => {
  it('numbers its lines and colours its words', async () => {
    page('func main() {\n\treturn 42 // done\n}\n', { mime: 'text/plain', language: 'go' })
    await waitFor(() => expect(lines()).toEqual([['1', 'func main() {\n'], ['2', '\treturn 42 // done\n'], ['3', '}\n']]))
    const coloured = (kind: string) => Array.from(sheet().querySelectorAll(`[data-tok="${kind}"]`)).map((word) => word.textContent)
    expect(coloured('k')).toEqual(['func', 'return'])
    expect(coloured('n')).toEqual(['42'])
    expect(coloured('c')).toEqual(['// done'])
  })

  it('leaves a very long file uncoloured, with every line still numbered', async () => {
    page('return 1\n'.repeat(4001), { mime: 'text/plain', language: 'go' })
    await waitFor(() => expect(lines()).toHaveLength(4001))
    expect(lines().at(-1)).toEqual(['4001', 'return 1\n'])
    expect(sheet().querySelector('[data-tok]')).toBeNull()
  })
})

describe('a table', () => {
  it('puts the first row on top and tells the numbers from the words', async () => {
    page('name,depth,note\n"Pier, north",4.5,"old ""stone"""\nSlip,2,sand', { mime: 'text/csv' })
    await screen.findByTestId('table-viewer')
    expect(cells('columnheader')).toEqual(['name', 'depth', 'note'])
    expect(cells('cell')).toEqual(['Pier, north', '4.5', 'old "stone"', 'Slip', '2', 'sand'])
    expect(screen.getByRole('cell', { name: '4.5' })).toHaveAttribute('data-number')
    expect(screen.getByRole('columnheader', { name: 'depth' })).toHaveAttribute('data-number')
    expect(screen.getByRole('cell', { name: 'Slip' })).not.toHaveAttribute('data-number')
  })

  it('reads tabs the same way, and fills a short row up', async () => {
    page('a\tb\n1\n2\t3', { mime: 'text/tab-separated-values' })
    await screen.findByTestId('table-viewer')
    expect(cells('columnheader')).toEqual(['a', 'b'])
    expect(cells('cell')).toEqual(['1', '', '2', '3'])
  })

  it('shows the first thousand rows and says how many more there are', async () => {
    page(['n', ...Array.from({ length: 1005 }, (_, i) => String(i))].join('\n'), { mime: 'text/csv' })
    await screen.findByTestId('table-viewer')
    expect(screen.getAllByRole('row')).toHaveLength(1000)
    expect(sheet()).toHaveTextContent('6 more rows. Open the file to see them all.')
  })
})

describe('JSON', () => {
  it('is a tree that opens and closes, two levels open at first', async () => {
    page('{"name":"Pier","depth":4.5,"open":true,"was":null,"tags":["old",{"deep":1}]}', { mime: 'application/json', language: 'json' })
    const tree = within(await screen.findByTestId('json-tree-viewer'))
    for (const [text, kind] of [['"Pier"', 'string'], ['4.5', 'number'], ['true', 'boolean'], ['null', 'null']]) {
      expect(tree.getByText(text)).toHaveAttribute('data-type', kind)
    }
    const list = tree.getByRole('button', { name: 'tags[2]' })
    expect(list).toHaveAttribute('aria-expanded', 'true')
    expect(tree.getByText('"old"')).toBeInTheDocument()
    const deeper = tree.getByRole('button', { name: '1{1}' })
    expect(deeper).toHaveAttribute('aria-expanded', 'false')
    expect(tree.queryByText('deep')).toBeNull()

    fireEvent.click(deeper)
    expect(tree.getByText('deep')).toBeInTheDocument()
    fireEvent.click(list)
    expect(tree.queryByText('"old"')).toBeNull()
  })

  it('that cannot be read as such is shown line by line', async () => {
    page('{"name": "Pier",\n oops', { mime: 'application/json', language: 'json' })
    await waitFor(() => expect(lines().map(([n]) => n)).toEqual(['1', '2']))
    expect(screen.queryByTestId('json-tree-viewer')).toBeNull()
  })
})

describe('when there is nothing to show', () => {
  it('says that the file is empty', async () => {
    page('  \n\n', { mime: 'text/markdown' })
    expect(await within(sheet()).findByText('This file is empty.')).toBeInTheDocument()
  })

  it('says that the words are on their way', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(() => {}))
    render(<QueryClientProvider client={new QueryClient()}><TextPage src="/slow" title="Slow" /></QueryClientProvider>)
    // Said to whoever cannot see the grey lines, and no word of a file yet.
    expect(within(sheet()).getByText('Loading…')).toBeInTheDocument()
    expect(within(sheet()).queryByRole('status')).toBeNull()
    expect(sheet()).not.toHaveTextContent('This file is empty.')
  })

  it('says that the file could not be read, and reads it again when asked', async () => {
    let times = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => (times++ === 0 ? new Response('no', { status: 500 }) : new Response('Here it is.')))
    render(<QueryClientProvider client={new QueryClient()}><TextPage src="/file" title="Tide notes" mime="text/plain" /></QueryClientProvider>)
    expect(await screen.findByRole('status')).toHaveTextContent('The text of this file could not be read.')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await within(sheet()).findByText('Here it is.')).toBeInTheDocument()
    expect(screen.queryByRole('status')).toBeNull()
    expect(times).toBe(2)
  })
})
