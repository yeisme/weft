import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useBorrowedFocus } from './useBorrowedFocus'

afterEach(cleanup)

function tile(id: string) {
  const el = document.createElement('div')
  el.dataset.assetTile = 'true'
  el.dataset.testid = `asset-tile-${id}`
  const button = document.createElement('button')
  button.setAttribute('role', 'button')
  button.tabIndex = 0
  el.append(button)
  document.body.append(el)
  return button
}

describe('useBorrowedFocus', () => {
  it('takes focus for Quick Look and returns it to the last shown tile', () => {
    const before = tile('a')
    const last = tile('b')
    const quick = document.createElement('div'); quick.tabIndex = -1; document.body.append(quick)
    before.focus()
    const ref = { current: quick as HTMLElement }
    const { rerender, unmount } = renderHook(({ id }) => useBorrowedFocus(ref, id), { initialProps: { id: 'a' } })
    expect(document.activeElement).toBe(quick)
    rerender({ id: 'b' })
    unmount()
    expect(document.activeElement).toBe(last)
  })

  it('leaves somebody typing alone', () => {
    const input = document.createElement('input'); document.body.append(input); input.focus()
    const quick = document.createElement('div'); quick.tabIndex = -1; document.body.append(quick)
    const ref = { current: quick as HTMLElement }
    renderHook(() => useBorrowedFocus(ref, 'a'))
    expect(document.activeElement).toBe(input)
    act(() => input.remove())
  })
})
