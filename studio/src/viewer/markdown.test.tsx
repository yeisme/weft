import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ShareMarkdown, shownInText } from './markdown'
import type { PackAsset } from './pack'

const picture: PackAsset = { id: 'ast_proof', title: '打样照片', summary: '', file: 'proof.png', kind: 'image', mime: 'image/png', size: 3, url: 'blob:share/1', open: async () => null }
const assets = new Map([[picture.id, picture]])

describe('ShareMarkdown', () => {
  it('renders safe headings, lists, links, and code blocks', () => {
    render(<ShareMarkdown content={'# Hello\n\n- One\n- Two\n\n[Docs](https://example.com)\n\n```\nconst x = 1\n```'} />)
    expect(screen.getByRole('heading', { name: 'Hello' })).toBeInTheDocument()
    expect(screen.getByRole('list')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('href', 'https://example.com')
    expect(screen.getByText('const x = 1')).toBeInTheDocument()
  })

  it('sets a text as a document does: tables, remarks, marks and footnotes', () => {
    const { container } = render(<ShareMarkdown content={[
      '把**要交的**收在一起：*纸样*、~~旧版~~、`K 100`、==出血==。[^1]',
      '| 纸张 | 克重 |\n| :--- | ---: |\n| 象牙卡 | 300 |',
      '> [!warning]- 点开看\n> 覆膜后偏深。',
      '> 先看黑色。',
      '- [x] 纸张确认\n- [ ] 装订确认',
      '[^1]: 以纸样为准。',
    ].join('\n\n')} />)
    expect(screen.getByRole('cell', { name: '300' })).toHaveStyle({ textAlign: 'right' })
    for (const mark of ['strong', 'em', 'del', 'code', 'mark', 'blockquote']) expect(container.querySelector(mark)).not.toBeNull()
    expect(container.querySelector('details[data-tone="warn"]')).not.toHaveAttribute('open')
    expect(screen.getByRole('checkbox', { name: '纸张确认' })).toBeChecked()
    expect(screen.getByRole('button', { name: '脚注 1' })).toHaveAttribute('title', '以纸样为准。')
    expect(screen.getByRole('button', { name: '回到正文' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/\*\*|~~|==|\[!|\|/)
  })

  it('keeps what points into the vault as words, and links only what leads out', () => {
    const { container } = render(<ShareMarkdown assets={assets} content={[
      '见 [手册](https://example.org/a)、[本地](/vault/private)、[脚本](javascript:alert)。',
      '@[确认纸张](weft://task/tsk_1)、[[装订方式]]、@[打样照片](weft://asset/ast_proof)、@[旧刀模](weft://asset/ast_gone)。',
      '<img src="x" onerror="alert(1)">',
      'Unavailable asset',
      'Unavailable asset',
    ].join('\n\n')} />)
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['https://example.org/a', '#file-ast_proof'])
    expect(container.textContent).toContain('确认纸张、装订方式、打样照片、旧刀模')
    expect(container.textContent).not.toMatch(/weft:|javascript|private|Unavailable/)
    expect(screen.getByText('这里原有 2 个文件，没有随分享带上。')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('draws a drawing as a picture, and sets a formula once the typesetter is there', async () => {
    const { container } = render(<ShareMarkdown content={[
      '```svg\n<svg viewBox="0 0 24 24"><script>alert(1)</script><path d="M0 0L24 24" stroke="#000"/></svg>\n```',
      '$$\nE = mc^2\n$$',
      '$$\n\\frac{1}{\n$$',
    ].join('\n\n')} />)
    expect(screen.getByRole('img', { name: '图' }).getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    expect(container.querySelector('script')).toBeNull()
    await vi.waitFor(() => expect(container.querySelector('[role="math"] math')).not.toBeNull())
    expect(screen.getByText('这个公式排不出来。')).toBeInTheDocument()
  })

  it('knows which files the text already shows', () => {
    expect([...shownInText('weft://asset/ast_a\n\n> [!tip] 看\n> ![图](weft://asset/ast_b)\n\n见 @[名字](weft://asset/ast_c)')]).toEqual(['ast_a', 'ast_b'])
  })
})
