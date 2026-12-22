import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { useUIStore } from '../../state/ui'
import { AgentDraftProvider } from './AgentDraftProvider'
import { useAgentThreadDraft } from './useAgentThreadDraft'

afterEach(cleanup)

function mount(sid: string | null) {
  return renderHook((id: string | null) => useAgentThreadDraft(id), { initialProps: sid })
}

describe('useAgentThreadDraft', () => {
  it('locks synchronously across both composers and unlocks for follow-up', () => {
    const { result } = renderHook(() => [useAgentThreadDraft('a'), useAgentThreadDraft('a')] as const,
      { wrapper: AgentDraftProvider })
    const [drawer, floating] = result.current
    act(() => {
      expect(drawer.beginSend()).toBe(true)
      expect(floating.beginSend()).toBe(false)
    })
    expect(result.current.every((composer) => composer.sending)).toBe(true)
    act(() => drawer.endSend())
    expect(result.current.some((composer) => composer.sending)).toBe(false)
    act(() => {
      expect(floating.beginSend()).toBe(true)
      floating.endSend()
    })
  })

  it('does not promote a new draft after navigation away and back', () => {
    const { result, rerender } = mount(null)
    act(() => result.current.setReply('first'))
    const sent = result.current
    act(() => { sent.beginSend() })
    rerender('other')
    rerender(null)
    act(() => result.current.setReply('different'))
    act(() => {
      expect(sent.onSessionCreated('late')).toBe(false)
      sent.acknowledgeSend('late')
      sent.endSend()
    })
    expect(result.current.reply).toBe('different')
    rerender('late')
    expect(result.current.reply).toBe('')
  })

  it('detects batched navigation even without a composer rerender', () => {
    const { result } = mount(null)
    const sent = result.current
    const original = useUIStore.getState().activeSessionId
    act(() => {
      sent.beginSend()
      useUIStore.setState({ activeSessionId: 'other' })
      useUIStore.setState({ activeSessionId: original })
      expect(sent.onSessionCreated('late')).toBe(false)
      sent.endSend()
    })
  })

  it('isolates sessions, restores all fields and binds delayed updates to their source', () => {
    const { result, rerender } = mount('a')
    const a = result.current
    act(() => {
      a.setReply('hello')
      a.setEntities([{ id: '1', kind: 'asset', title: 'A' }])
      a.setSelectedSkillSlug('design')
      a.setOutputFormat('svg')
    })
    rerender('b')
    expect(result.current).toMatchObject({ reply: '', entities: [], selectedSkillSlug: null, outputFormat: null })
    act(() => a.setReply((text) => text + '!'))
    expect(result.current.reply).toBe('')
    rerender('a')
    expect(result.current).toMatchObject({ reply: 'hello!', entities: [{ id: '1' }], selectedSkillSlug: 'design', outputFormat: 'svg' })
  })

  it('clears only the acknowledged session even with identical text', () => {
    const { result, rerender } = mount('a')
    act(() => result.current.setReply('same'))
    const sent = result.current
    rerender('b')
    act(() => result.current.setReply('same'))
    act(() => sent.acknowledgeSend('a'))
    expect(result.current.reply).toBe('same')
    rerender('a')
    expect(result.current.reply).toBe('')
  })

  it('promotes the first draft before prompt completion and keeps all subsequent edits', () => {
    const { result, rerender } = mount(null)
    act(() => {
      result.current.setReply('first')
      result.current.setEntities([{ id: '1', kind: 'asset', title: 'A' }])
      result.current.setSelectedSkillSlug('design')
    })
    const sent = result.current
    act(() => { sent.beginSend() })
    act(() => result.current.setReply('continued'))
    act(() => { expect(sent.onSessionCreated('new')).toBe(true) })
    rerender('new')
    expect(result.current.reply).toBe('continued')
    act(() => result.current.setReply('continued again'))
    act(() => { sent.acknowledgeSend('new'); sent.endSend() })
    expect(result.current).toMatchObject({ reply: 'continued again', entities: [{ id: '1' }], selectedSkillSlug: 'design' })
    rerender(null)
    expect(result.current.reply).toBe('')
  })

  it('clears an unchanged first send without clearing another new draft', () => {
    const { result, rerender } = mount(null)
    act(() => result.current.setReply('first'))
    const sent = result.current
    act(() => { expect(sent.onSessionCreated('new')).toBe(true) })
    act(() => result.current.setReply('another'))
    act(() => { sent.acknowledgeSend('new'); sent.endSend() })
    expect(result.current.reply).toBe('another')
    rerender('new')
    expect(result.current.reply).toBe('')
  })

  it('evicts the least recently edited draft and forgets all on unmount', () => {
    const { result, rerender, unmount } = mount('0')
    for (let i = 0; i <= 32; i++) {
      rerender(String(i))
      act(() => result.current.setReply(String(i)))
    }
    rerender('0')
    expect(result.current.reply).toBe('')
    rerender('1')
    expect(result.current.reply).toBe('1')
    unmount()
    expect(mount('1').result.current.reply).toBe('')
  })
})
