import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { ImportPreviewModal, NewPackModal } from './MonetizeModals'

beforeEach(() => setStudioLocale('zh-CN'))
afterEach(() => cleanup())

describe('Monetize mutation dialogs', () => {
  it('keeps new-pack creation available when the request fails and omits USD price inputs', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('create failed'))
    render(<NewPackModal open onClose={vi.fn()} onCreate={onCreate} />)

    expect(screen.queryByPlaceholderText('USD')).toBeNull()
    expect(document.querySelector('input[type="number"]')).toBeNull()

    fireEvent.change(screen.getByPlaceholderText('输入项目名称…'), { target: { value: '新作品' } })
    fireEvent.click(screen.getByRole('button', { name: '创建' }))

    await waitFor(() => expect(onCreate).toHaveBeenCalledWith('新作品', 'free', 0))
    expect(screen.getByDisplayValue('新作品')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '创建' })).toBeEnabled()
  })

  it('keeps import confirmation available when the request fails', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('import failed'))
    const onError = vi.fn()
    render(
      <ImportPreviewModal
        preview={{ imported: 1, deduplicated: 0, projects_imported: 1, issues: [] }}
        onClose={vi.fn()}
        onConfirm={onConfirm}
        onError={onError}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '确认导入' }))

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('button', { name: '确认导入' })).toBeEnabled()
    expect(screen.getByText('导入 .weftpack 预检')).toBeInTheDocument()
    expect(onError).toHaveBeenCalledTimes(1)
  })
})
