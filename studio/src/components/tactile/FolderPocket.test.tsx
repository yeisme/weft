import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FolderPocket } from './FolderPocket'

describe('folder pocket', () => {
  it('shows at most three covers and keeps an empty pile visibly empty', () => {
    const { rerender } = render(<FolderPocket ids={['a', 'b', 'c', 'd']} />)
    expect(document.querySelectorAll('.weft-pocket img')).toHaveLength(3)
    expect(document.querySelector('.weft-pocket')).not.toHaveAttribute('data-pile')

    rerender(<FolderPocket ids={[]} pile />)
    expect(document.querySelectorAll('.weft-pocket img')).toHaveLength(0)
    expect(document.querySelector('.weft-pocket-blank')).toBeInTheDocument()
    expect(document.querySelector('.weft-pocket')).toHaveAttribute('data-pile', 'true')
  })

  it('removes a cover that fails to load', () => {
    render(<FolderPocket ids={['a', 'b']} />)
    const covers = Array.from(document.querySelectorAll('.weft-pocket img'))
    fireEvent.error(covers[0]!)
    expect(document.querySelectorAll('.weft-pocket img')).toHaveLength(1)
  })
})
