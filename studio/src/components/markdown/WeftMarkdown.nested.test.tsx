import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { WeftMarkdown } from './WeftMarkdown'

describe('Markdown renderer nested structures', () => {
  it('renders nested lists inside their parent li, reports nested task lines, and keeps column alignment', () => {
    const onToggleTask = vi.fn()
    render(
      <WeftMarkdown
        content={'- parent\n  - [ ] child task\n\n| left | right |\n| :--- | ---: |\n| a | b |'}
        showToolbar={false}
        showMetaStrip={false}
        onToggleTask={onToggleTask}
      />,
    )

    const outer = screen.getAllByRole('list')[0]!
    const parent = within(outer).getAllByRole('listitem')[0]!
    expect(within(parent).getByRole('list')).toBeInTheDocument()

    const nestedTask = screen.getByRole('checkbox', { name: 'child task' })
    fireEvent.click(nestedTask)
    expect(onToggleTask).toHaveBeenCalledWith(1, true)

    const table = screen.getByRole('table')
    const cells = within(table).getAllByRole('columnheader')
    expect(cells[0]).toHaveStyle({ textAlign: 'left' })
    expect(cells[1]).toHaveStyle({ textAlign: 'right' })
  })
})
