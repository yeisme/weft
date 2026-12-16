import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { ShareMarkdown } from './markdown'

describe('ShareMarkdown', () => {
  it('renders safe headings, lists, links, and code blocks', () => {
    render(<ShareMarkdown content={'# Hello\n\n- One\n- Two\n\n[Docs](https://example.com)\n\n```\nconst x = 1\n```'} />)
    expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://example.com')
    expect(screen.getByText('const x = 1')).toBeInTheDocument()
  })
})
