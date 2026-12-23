import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { PaperReaderStage } from './PaperReaderStage'

/** The paginator starts a new page once one holds 980 characters, so this is exactly two pages. */
const TWO_PAGES = `# Direction\n\n${'alpha '.repeat(100)}\n\n## Texture\n\n${'bravo '.repeat(100)}`

const counter = () => document.querySelector('.weft-reader-page-current')?.textContent
const cover = () => screen.getByRole('button', { name: '打开第 1 页：Studio notes' })

/** Stands in for Quick Look, which listens on `window` in the bubble phase. */
function listenLikeQuickLook() {
  const heard = vi.fn()
  const listener = (event: KeyboardEvent) => heard(event.key)
  window.addEventListener('keydown', listener)
  return { heard, stop: () => window.removeEventListener('keydown', listener) }
}

afterEach(() => setStudioLocale('zh-CN'))

describe('PaperReaderStage', () => {
  it('starts on a cover and turns to a rendered markdown page', () => {
    render(
      <PaperReaderStage
        title="Studio notes"
        content={'# Direction\n\nA quiet material study.\n\n## Texture\n\nPaper, shadow, and a measured turn.'}
      />,
    )

    expect(screen.getByText(/向右翻阅/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: '下一页' }))

    expect(screen.getByTestId('weft-md-rendered')).toHaveTextContent('Direction')
  })

  it('jumps from the index and exposes source markdown in reading tools', () => {
    render(
      <PaperReaderStage
        title="Archive"
        content={'# One\n\nFirst page.\n\n## Two\n\nSecond page.'}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: /One/ }))
    fireEvent.click(screen.getByRole('button', { name: '阅读工具' }))
    fireEvent.click(screen.getByRole('button', { name: '显示源 Markdown' }))

    expect(screen.getByTestId('paper-reader-source')).toHaveTextContent('# One')
  })

  it('opens page 1 from the cover button, by click and by Enter', async () => {
    const user = userEvent.setup()
    render(<PaperReaderStage title="Studio notes" content={TWO_PAGES} />)
    expect(cover().tagName).toBe('BUTTON')

    await user.click(cover())
    expect(counter()).toBe('01 / 02')

    await user.click(screen.getByRole('button', { name: /封面/ }))
    act(() => cover().focus())
    await user.keyboard('{Enter}')
    expect(counter()).toBe('01 / 02')
  })

  it('turns pages with the page keys and lets the first and last page through to Quick Look', () => {
    const quickLook = listenLikeQuickLook()
    render(<PaperReaderStage title="Studio notes" content={TWO_PAGES} />)
    // `fireEvent` returns false when the event was default-prevented, i.e. the reader took the key.
    const press = (key: string) => fireEvent.keyDown(screen.getByTestId('paper-reader-stage'), { key })

    for (const key of ['ArrowLeft', 'PageUp', 'Home']) expect(press(key), key).toBe(true)
    expect(quickLook.heard.mock.calls.flat()).toEqual(['ArrowLeft', 'PageUp', 'Home'])
    quickLook.heard.mockClear()

    expect(press('ArrowRight')).toBe(false)
    expect(counter()).toBe('01 / 02')
    expect(press('ArrowRight')).toBe(false)
    expect(counter()).toBe('02 / 02')
    expect(press('Home')).toBe(false)
    expect(counter()).toBe('00 / 02')
    expect(press('End')).toBe(false)
    expect(counter()).toBe('02 / 02')
    expect(press('PageUp')).toBe(false)
    expect(counter()).toBe('01 / 02')
    expect(press('PageDown')).toBe(false)
    expect(counter()).toBe('02 / 02')
    expect(press('ArrowLeft')).toBe(false)
    expect(counter()).toBe('01 / 02')
    // A consumed key never reaches Quick Look.
    expect(quickLook.heard).not.toHaveBeenCalled()

    press('End')
    for (const key of ['ArrowRight', 'PageDown', 'End']) expect(press(key), key).toBe(true)
    expect(quickLook.heard.mock.calls.flat()).toEqual(['ArrowRight', 'PageDown', 'End'])
    expect(counter()).toBe('02 / 02')
    quickLook.stop()
  })

  it('leaves keys alone when they are typed elsewhere or carry a modifier', () => {
    const quickLook = listenLikeQuickLook()
    render(
      <>
        <PaperReaderStage title="Studio notes" content={TWO_PAGES} />
        <textarea aria-label="composer" />
        <div data-testid="right-inspector">
          <button type="button">sidebar tab</button>
        </div>
        <div data-popover-open="true">
          <button type="button">menu row</button>
        </div>
        <div role="separator" tabIndex={0} aria-label="rail splitter" />
        <div role="dialog" aria-label="share">
          <button type="button">copy link</button>
        </div>
      </>,
    )
    const stage = screen.getByTestId('paper-reader-stage')
    fireEvent.keyDown(stage, { key: 'ArrowRight' })
    expect(counter()).toBe('01 / 02')
    quickLook.heard.mockClear()

    const elsewhere = [
      screen.getByRole('textbox', { name: 'composer' }),
      screen.getByRole('button', { name: 'sidebar tab' }),
      screen.getByRole('button', { name: 'menu row' }),
      screen.getByRole('separator', { name: 'rail splitter' }),
      screen.getByRole('button', { name: 'copy link' }),
    ]
    for (const target of elsewhere) {
      for (const key of ['ArrowRight', 'ArrowLeft', 'PageDown', 'End', 'Home']) {
        expect(fireEvent.keyDown(target, { key }), `${target.textContent} ${key}`).toBe(true)
      }
    }
    for (const modifier of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey']) {
      expect(fireEvent.keyDown(stage, { key: 'ArrowRight', [modifier]: true }), modifier).toBe(true)
      expect(fireEvent.keyDown(stage, { key: 'ArrowLeft', [modifier]: true }), modifier).toBe(true)
    }
    expect(counter()).toBe('01 / 02')
    expect(quickLook.heard).toHaveBeenCalledTimes(elsewhere.length * 5 + 8)
    quickLook.stop()
  })

  it('shows hints that match what the keys do, in both languages', () => {
    const { unmount } = render(<PaperReaderStage title="Studio notes" content={TWO_PAGES} />)
    expect(screen.getByText('← / → 翻页')).toBeInTheDocument()
    expect(screen.getByText('空格 · 收起')).toBeInTheDocument()
    unmount()

    setStudioLocale('en')
    render(<PaperReaderStage title="Studio notes" content={TWO_PAGES} />)
    expect(screen.getByText('← / → TURN PAGES')).toBeInTheDocument()
    expect(screen.getByText('SPACE · CLOSE')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open page 1 of Studio notes' })).toBeInTheDocument()
  })
})
