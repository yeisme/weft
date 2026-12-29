import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { BuildFindReplaceBar, findDocumentMatches, replaceAllDocumentMatches } from './BuildFindReplaceBar'

it('keeps offsets in the original string when case folding would grow a character', () => {
  expect(findDocumentMatches('İ before HELLO', 'hello', false)).toEqual([{ start: 9, end: 14 }])
  expect(replaceAllDocumentMatches('İ 🌱 a+b?', 'A+B?', '$1', false)).toEqual({ next: 'İ 🌱 $1', count: 1 })
  expect(findDocumentMatches('a.b./[', '.[', false)).toEqual([])
})

it('keeps Enter and Escape for the IME and gives the find controls accessible names', () => {
  const close = vi.fn()
  const textarea = document.createElement('textarea')
  textarea.value = '纸样 纸样'
  render(<BuildFindReplaceBar open doc={textarea.value} readOnly={false} textareaRef={{ current: textarea }} onCommitDoc={vi.fn()} onClose={close} />)
  const field = screen.getByTestId('build-find-input')
  fireEvent.change(field, { target: { value: '纸样' } })
  fireEvent.keyDown(field, { key: 'Enter', isComposing: true })
  fireEvent.keyDown(field, { key: 'Escape', isComposing: true })
  expect(close).not.toHaveBeenCalled()
  expect(screen.getByTestId('build-find-count')).toHaveTextContent('1/2')
  fireEvent.keyDown(field, { key: 'Enter' })
  expect([textarea.selectionStart, textarea.selectionEnd]).toEqual([3, 5])
  expect(screen.getByTestId('build-find-toggle-replace')).toHaveAccessibleName()
  expect(field).toHaveAccessibleName()
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(close).toHaveBeenCalledOnce()
})
