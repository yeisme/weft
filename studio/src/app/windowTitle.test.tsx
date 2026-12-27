import { render } from '@testing-library/react'
import { expect, it } from 'vitest'
import { useWindowTitle } from './windowTitle'

function Named({ name, depth }: { name?: string; depth: 1 | 2 | 3 }) {
  useWindowTitle(name, depth)
  return null
}

it('names the tab after the one thing that is open, and goes back when it is closed', () => {
  const page = render(<Named name="全部素材" depth={1} />)
  expect(document.title).toBe('全部素材 · Weft')
  const picture = render(<Named name="科林斯头盔" depth={3} />)
  const folder = render(<Named name="器物" depth={2} />) // it comes later, but the picture is what somebody looks at
  expect(document.title).toBe('科林斯头盔 · Weft')
  picture.rerender(<Named name="水边" depth={3} />)
  expect(document.title).toBe('水边 · Weft')
  picture.unmount()
  expect(document.title).toBe('器物 · Weft')
  folder.rerender(<Named depth={2} />)
  expect(document.title).toBe('全部素材 · Weft')
  folder.unmount()
  page.unmount()
  expect(document.title).toBe('Weft')
})
