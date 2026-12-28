import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../../i18n'
import { createStudioQueryClient } from '../../../state/queryClient'
import { useUIStore } from '../../../state/ui'
import { SessionList } from './SessionList'

let titles: Record<string, string>
const asked = vi.fn()

function List() {
  const anchor = useRef<HTMLButtonElement>(null)
  return <><button ref={anchor} type="button">Conversations</button><SessionList anchorRef={anchor} agents={[]} activeId={null} onPick={() => {}} onClose={() => {}} /></>
}

beforeEach(() => {
  setStudioLocale('zh-CN')
  useUIStore.setState({ daemonReadonly: false })
  titles = { a: '海报的配色', b: '字体' }
  asked.mockReset()
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const id = /\/sessions\/(\w+)$/.exec(String(url))?.[1]
    if (id && init?.method === 'PATCH') { titles[id] = JSON.parse(String(init.body)).title; asked('rename', id); return Response.json({ id, title: titles[id] }) }
    if (id && init?.method === 'DELETE') { delete titles[id]; asked('delete', id); return new Response(null, { status: 204 }) }
    return Response.json({ items: Object.entries(titles).map(([key, title]) => ({ id: key, title, status: 'completed', created_at: '2026-01-01T00:00:00Z' })) })
  })
})
afterEach(() => vi.restoreAllMocks())

describe('earlier conversations', () => {
  it('a new name is typed at once, and the row has the focus again afterwards', async () => {
    render(<QueryClientProvider client={createStudioQueryClient()}><List /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: '改名：海报的配色' }))
    const field = screen.getByLabelText<HTMLInputElement>('对话的名字')
    expect(field).toHaveFocus()
    expect(field.value.slice(field.selectionStart ?? 0, field.selectionEnd ?? 0)).toBe('海报的配色')
    fireEvent.change(field, { target: { value: '暖底冷色' } })
    fireEvent.submit(field.closest('form')!)
    expect(await screen.findByText('暖底冷色')).toBeInTheDocument()
    expect(screen.getByTestId('agent-session-item-a')).toHaveFocus()
  })

  it('asks before deleting, with the focus on the answer that changes nothing', async () => {
    render(<QueryClientProvider client={createStudioQueryClient()}><List /></QueryClientProvider>)
    fireEvent.click(await screen.findByRole('button', { name: '删除：字体' }))
    const question = screen.getByRole('alertdialog')
    expect(within(question).getByRole('button', { name: '留着' })).toHaveFocus()
    expect(asked).not.toHaveBeenCalled()
    fireEvent.click(within(question).getByRole('button', { name: '删除' }))
    await waitFor(() => expect(screen.queryByText('字体')).toBeNull())
    expect(asked).toHaveBeenCalledWith('delete', 'b')
  })
})
