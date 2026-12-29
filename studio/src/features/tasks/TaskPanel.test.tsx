import { QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskDTO } from '../../api/endpoints/tasks'
import type { TopicDTO } from '../../api/endpoints/topics'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { createStudioQueryClient } from '../../state/queryClient'
import { TaskDetailModal, type TaskDetailModalProps } from './TaskDetailModal'

const TASK: TaskDTO = { id: 't1', title: '选封面', description_md: '看看 @[夜色](weft://asset/a1)', status: 'todo', priority: 'p2', assignee_kind: 'user', sort_order: 1, topic_id: 'top', project_id: 'p1', tags: ['ui'], created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z' }
const TOPICS = [{ id: 'top', slug: 'top', name: '画册', status: 'active', sort_order: 1, modules: [{ id: 'm1', topic_id: 'top', name: '封面', kind: 'design', status: 'active', sort_order: 1 }] }] as unknown as TopicDTO[]
const DOCS = [{ id: 'p1', title: '秋季画册' }] as unknown as CreatorProjectDTO[]

const show = (over: Partial<TaskDetailModalProps> = {}) => {
  const props: TaskDetailModalProps = {
    open: true, task: TASK, topics: TOPICS, agents: [], projects: DOCS, readOnly: false, onClose: vi.fn(), onCreate: vi.fn().mockResolvedValue(undefined), onUpdate: vi.fn().mockResolvedValue(true), onDelete: vi.fn().mockResolvedValue(undefined), onStageDispatch: vi.fn(), onOpenProject: vi.fn(), ...over,
  }
  const client = createStudioQueryClient()
  const at = (next: Partial<TaskDetailModalProps>) => <QueryClientProvider client={client}><MemoryRouter><TaskDetailModal {...props} {...next} /></MemoryRouter></QueryClientProvider>
  const view = render(at({}))
  return { ...props, unmount: view.unmount, again: (next: Partial<TaskDetailModalProps>) => view.rerender(at(next)) }
}
const choose = (testId: string, option: RegExp) => {
  fireEvent.click(screen.getByTestId(testId))
  fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: option }))
}

beforeEach(() => { vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ items: [] })) })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('one task', () => {
  it('writes down each thing that is chosen at once, and only that thing', async () => {
    const { onUpdate } = show()
    choose('task-status-select', /进行中/)
    expect(onUpdate).toHaveBeenLastCalledWith(TASK, { status: 'in_progress' })
    // It is to be seen before the list has heard of it.
    expect(screen.getByTestId('task-status-select')).toHaveTextContent('进行中')
    fireEvent.click(screen.getByTestId('task-detail-tick'))
    expect(onUpdate).toHaveBeenLastCalledWith(TASK, { status: 'done' })
    choose('task-topic-select', /没有/)
    expect(onUpdate).toHaveBeenLastCalledWith(TASK, { topic_id: '', module_id: '' })
    await waitFor(() => expect(screen.queryByTestId('task-module-select')).toBeNull())
  })

  it('takes a day with a press, and one that is typed only when it is all there', () => {
    const { onUpdate } = show()
    fireEvent.click(screen.getByTestId('task-due-btn'))
    const field = screen.getByTestId('task-due-input')
    fireEvent.keyDown(field, { key: '2' })
    fireEvent.change(field, { target: { value: '0002-12-31' } })
    expect(onUpdate).not.toHaveBeenCalled()
    fireEvent.change(field, { target: { value: '2027-01-15' } })
    fireEvent.keyDown(field, { key: 'Enter' })
    expect(onUpdate).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenLastCalledWith(TASK, { due_at: '2027-01-15T23:59:59Z' })
  })

  it('reads what it is about, and is written on where it stands', () => {
    const { onUpdate } = show()
    expect(screen.getByTestId('task-desc-view')).toHaveTextContent('看看')
    expect(screen.getByTestId('task-desc-view')).not.toHaveTextContent('weft://')
    const field = screen.getByTestId('task-desc-input')
    fireEvent.focus(field)
    expect(screen.queryByTestId('task-desc-view')).toBeNull()
    fireEvent.change(field, { target: { value: '两张都试试' } })
    fireEvent.blur(field)
    expect(onUpdate).toHaveBeenCalledWith(TASK, { description_md: '两张都试试' })
    expect(screen.getByTestId('task-desc-view')).toHaveTextContent('两张都试试')
  })

  it('does not write down an empty name or one that did not change', () => {
    const { onUpdate } = show()
    const name = screen.getByTestId('task-title-input')
    fireEvent.blur(name)
    fireEvent.change(name, { target: { value: '  ' } })
    fireEvent.blur(name)
    expect(onUpdate).not.toHaveBeenCalled()
    expect(name).toHaveValue('选封面')
  })

  it('writes down the last words when somebody goes to another task', () => {
    const { onUpdate, again } = show()
    fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: '选两张封面' } })
    again({ task: { ...TASK, id: 't2', title: '另一个' } })
    expect(onUpdate).toHaveBeenCalledWith(TASK, { title: '选两张封面' })
    expect(screen.getByTestId('task-title-input')).toHaveValue('另一个')
  })

  it('asks before it is deleted, and does not write to it afterwards', async () => {
    const { onUpdate, onDelete, onClose, unmount } = show()
    fireEvent.click(screen.getByTestId('task-more-btn'))
    fireEvent.click(screen.getByTestId('context-menu-item-delete'))
    expect(onDelete).not.toHaveBeenCalled()
    fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: '不要了' } })
    fireEvent.click(within(screen.getByTestId('task-detail-delete')).getByText('删除'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onDelete).toHaveBeenCalledWith('t1')
    unmount()
    expect(onUpdate).not.toHaveBeenCalled()
  })

  it('is only read where nothing may be changed', () => {
    show({ readOnly: true })
    expect(screen.queryByTestId('task-status-select')).toBeNull()
    expect(screen.getByTestId('task-detail-form')).toHaveTextContent('画册')
    expect(screen.getByTestId('task-title-input')).toBeDisabled()
    expect(screen.queryByTestId('task-modal-run-agent-btn')).toBeNull()
  })
})

describe('a new task', () => {
  it('begins with what the place it is made in says, and is made with everything that was chosen', async () => {
    const { onCreate, onClose } = show({ task: null, initial: { status: 'in_progress', topic_id: 'top' } })
    fireEvent.change(screen.getByTestId('task-title-input'), { target: { value: ' 排版 ' } })
    choose('task-module-select', /封面/)
    choose('task-priority-select', /P1/)
    fireEvent.click(screen.getByTestId('task-detail-save-btn'))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(onCreate).toHaveBeenCalledWith({
      title: '排版', description_md: '', status: 'in_progress', priority: 'p1', due_at: '', topic_id: 'top', module_id: 'm1', assignee_kind: 'user', assignee_agent_id: '', project_id: '', tags: [], asset_ids: [],
    })
  })
})
