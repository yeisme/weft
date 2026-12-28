import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from './ui'

const screen = (phone: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: phone && query.includes('767'), media: query, addEventListener() {}, removeEventListener() {} }))
const start = useUIStore.getState()

beforeEach(() => useUIStore.setState({ ...start, agentPanel: null, agentDocked: false, agentContextPrompt: null, agentFocusNonce: 0 }, true))
afterEach(() => vi.unstubAllGlobals())

describe('putting something into the Agent’s box', () => {
  it.each([
    ['words', () => useUIStore.getState().writeToAgent('Polish this')],
    ['an asset', () => useUIStore.getState().sendAssetToAgent('ast_1', 'Polish this')],
  ])('%s: on a desk the box on the page takes it, and nothing unfolds', (_name, put) => {
    screen(false)
    put()
    expect(useUIStore.getState()).toMatchObject({ agentContextPrompt: 'Polish this', floatingComposerOpen: true, agentFocusNonce: 1, agentPanel: null })
  })

  it.each([
    ['words', () => useUIStore.getState().writeToAgent('Polish this')],
    ['an asset', () => useUIStore.getState().sendAssetToAgent('ast_1', 'Polish this')],
  ])('%s: a phone has no box on the page, so the conversation opens', (_name, put) => {
    screen(true)
    put()
    expect(useUIStore.getState()).toMatchObject({ agentContextPrompt: 'Polish this', agentPanel: 'thread' })
  })

  it('an asset alone leaves the words that are there', () => {
    screen(false)
    useUIStore.getState().writeToAgent('Compare')
    useUIStore.getState().sendAssetToAgent('ast_1')
    expect(useUIStore.getState()).toMatchObject({ selectedAssetId: 'ast_1', agentContextPrompt: 'Compare', agentFocusNonce: 2 })
  })
})
