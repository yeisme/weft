import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { MarkdownGenerativeUiBlock } from './MarkdownGenerativeUiBlock'
import { parseWeftUi } from './generativeUiSpec'

const a = {
  id: 'ast_1', title: 'Lake', media: 'image', stage: 'spark', rating: 4,
  tags: ['blue', 'blue', 'lake'], colors: ['#aaaaff'], width: 640, height: 480, size: 1024,
}
const b = { ...a, id: 'ast_2', title: 'Sky', tags: ['blue', 'sky'], rating: 0, colors: ['#aaaaee'] }
const c = { ...a, id: 'ast_3', title: 'Lake copy' }
const code = (...items: unknown[]) => JSON.stringify({ kind: 'asset-compare', title: 'Options', items })
const block = (...items: unknown[]) => <MarkdownGenerativeUiBlock kind="weft-ui" code={code(...items)} />

function Location() {
  const { pathname, search } = useLocation()
  return <output>{pathname}{search}</output>
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  setStudioLocale('en')
})

describe('weft-ui asset comparison', () => {
  it('accepts 2–6 distinct domain slugs and rejects malformed records and inherited kind keys', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ ...a, id: `item.${i}-v2` }))
    expect(parseWeftUi(code(...six)).ok).toBe(true)
    for (const items of [[], [a], [a, a], [...six, b], [a, null]]) {
      expect(parseWeftUi(code(...items)).ok).toBe(false)
    }
    for (const id of ['../a', 'x/y', 'file:bad', 'a&x=b', 'a?x', 'b%20', 'x'.repeat(65), ' z', 'z\n', 1]) {
      expect(parseWeftUi(code(a, { ...b, id })).ok).toBe(false)
    }
    for (const patch of [{ rating: 6 }, { rating: 0.5 }, { rating: '2' }, { stage: null }, { media: [] }, { tags: {} }]) {
      expect(parseWeftUi(code(a, { ...b, ...patch })).ok).toBe(false)
    }
    for (const kind of ['constructor', '__proto__']) expect(parseWeftUi(JSON.stringify({ kind })).ok).toBe(false)
  })

  it('bounds Unicode text and discards links, actions, arbitrary CSS and invalid measurements', () => {
    const result = parseWeftUi(code(a, {
      ...b, title: '🦊'.repeat(200), tags: Array.from({ length: 12 }, (_, i) => i + 'a'.repeat(80)),
      colors: ['url(https://bad.example)', '#abcdef', '#abc', '#fff000', 1, 'red', '#000000'],
      size: -1, width: 0, height: 1.5, url: 'https://bad.example', action: 'delete',
    }))
    if (!result.ok || result.specs[0].kind !== 'asset-compare') throw new Error('Missing comparison')
    const item = result.specs[0].items[1]
    expect(item.title).toBe('🦊'.repeat(120))
    expect(item.tags).toHaveLength(8)
    expect(item.tags[0]).toHaveLength(48)
    expect(item.colors).toEqual(['#ABCDEF', '#FFF000'])
    for (const key of ['size', 'width', 'height', 'url', 'action']) expect(item[key as keyof typeof item]).toBeUndefined()
  })

  it('keeps a missing blob unknown and distinguishes repeated titles', () => {
    setStudioLocale('en')
    render(block(a, { ...b, title: a.title, media: '' }))
    expect(screen.getByRole('combobox', { name: 'Asset A' })).toHaveTextContent('Lake · ast_1')
    expect(screen.getByRole('combobox', { name: 'Asset B' })).toHaveTextContent('Lake · ast_2')
    expect(screen.getByText('Images')).toBeVisible()
    expect(screen.getByText('—')).toBeVisible()
  })

  it('works outside a router and never fetches media or follows payload URLs', async () => {
    setStudioLocale('en')
    const fetch = vi.spyOn(globalThis, 'fetch')
    const user = userEvent.setup()
    const { container } = render(block({ ...a, url: 'https://bad.example', title: '<img src=x>' }, b, c))
    expect(container.querySelector('img,iframe,script,video,audio,source')).toBeNull()
    expect(screen.getByRole('link', { name: 'Open asset · <img src=x>' })).toHaveAttribute('href', '/library?asset=ast_1')
    expect(screen.getAllByText('blue')).toHaveLength(1)
    expect(screen.getByText('lake')).toBeVisible()
    expect(screen.getByText('sky')).toBeVisible()
    expect(screen.getByRole('img', { name: '#AAAAFF' })).toBeVisible()
    expect(screen.getAllByText('640 × 480')).toHaveLength(2)
    expect(screen.getAllByText('1 KiB')).toHaveLength(2)
    expect(screen.getByText('Unrated')).toBeVisible()
    const toggle = screen.getByRole('checkbox', { name: 'Differences only' })
    toggle.focus()
    await user.keyboard(' ')
    expect(screen.queryByText('Type')).toBeNull()
    expect(screen.queryByText('blue')).toBeNull()
    expect(screen.getByText('sky')).toBeVisible()
    const picker = screen.getByRole('combobox', { name: 'Asset B' })
    picker.focus()
    await user.keyboard('{Enter}{End}{Enter}')
    expect(picker).toHaveFocus()
    expect(picker).toHaveTextContent('Lake copy')
    expect(screen.getByText('All supplied attributes match')).toBeVisible()
    expect(fetch).not.toHaveBeenCalled()
  })

  it('exports only the visible A/B comparison as local, formula-safe UTF-8 CSV on explicit click', async () => {
    setStudioLocale('en')
    const user = userEvent.setup()
    const blobs: Blob[] = []
    const names: string[] = []
    const originalCreate = URL.createObjectURL
    const originalRevoke = URL.revokeObjectURL
    URL.createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)
      return 'blob:compare'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download)
    })
    try {
      render(block({ ...a, title: '=1+2', tags: ['blue', '@sum(A1)'] }, b, {
        ...c, title: '+A,"B"\n雪', tags: ['blue', '-1+2'], rating: 2,
      }))
      // The export stands in the menu of the figure.
      const download = async () => {
        await user.click(screen.getByRole('button', { name: 'More' }))
        await user.click(screen.getByRole('menuitem', { name: 'Export CSV' }))
      }
      const picker = screen.getByRole('combobox', { name: 'Asset B' })
      picker.focus()
      await user.keyboard('{Enter}{ArrowDown}{Enter}')
      expect(blobs).toHaveLength(0)
      await download()
      expect(names).toEqual(['weft-asset-compare.csv'])
      expect(blobs[0].type).toBe('text/csv;charset=utf-8')
      const bytes = new Uint8Array(await blobs[0].arrayBuffer())
      expect(Array.from(bytes.slice(0, 3))).toEqual([239, 187, 191])
      const full = new TextDecoder().decode(bytes)
      expect(full).toContain('"Shared tags","blue","blue"\r\n')
      expect(full).toContain('"Dimensions","640 × 480","640 × 480"\r\n')
      expect(full).toContain('"Palette","#AAAAFF","#AAAAFF"\r\n')
      await user.click(screen.getByRole('checkbox'))
      await download()
      expect(await blobs[1].text()).toEqual([
        '"Field","A","B"',
        `"Title","'=1+2","'+A,""B""\r\n雪"`,
        '"ID","ast_1","ast_3"',
        '"Rating","4","2"',
        `"Unique tags","'@sum(A1)","'-1+2"`,
        '',
      ].join('\r\n'))
      expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
      expect(document.querySelector('a[download]')).toBeNull()
    } finally {
      URL.createObjectURL = originalCreate
      URL.revokeObjectURL = originalRevoke
    }
  })

  it('swaps sides, follows only an explicit native link, and resets stale selections on streamed replacement', async () => {
    setStudioLocale('zh-CN')
    const user = userEvent.setup()
    const view = (...items: unknown[]) => <MemoryRouter>{block(...items)}<Location /></MemoryRouter>
    const { rerender } = render(view(a, b, c))
    await user.click(screen.getByRole('combobox', { name: '素材 A' }))
    await user.click(screen.getByRole('option', { name: 'Sky' }))
    expect(screen.getByRole('combobox', { name: '素材 B' })).toHaveTextContent('Lake')
    await user.click(screen.getByRole('combobox', { name: '素材 B' }))
    await user.click(screen.getByRole('option', { name: 'Lake copy' }))
    expect(screen.getByRole('status')).toHaveTextContent(/^\/$/)
    await user.click(screen.getByRole('link', { name: '打开素材 · Lake copy' }))
    expect(screen.getByRole('status')).toHaveTextContent('/library?asset=ast_3')
    rerender(view(a, b))
    expect(screen.getByRole('combobox', { name: '素材 A' })).toHaveTextContent('Lake')
    rerender(view(a, a))
    expect(screen.getByTestId('weft-ui-invalid')).toHaveTextContent('这组对照的数据不对')
    expect(screen.queryByRole('link')).toBeNull()
  })
})
