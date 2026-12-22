import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { PaperReaderStage } from './PaperReaderStage'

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
})
