import { useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ComposerInlineMirror, hasInlineHighlights, tokenizeComposerInline } from './ComposerInlineMirror'
import { RichMentionComposer } from './RichMentionComposer'
import type { AttachedEntity } from './agentEntities'

const sampleEntity: AttachedEntity = {
  kind: 'asset',
  id: 'ast_1',
  title: 'Swiss Hero Shot',
  subtitle: 'image',
}

describe('Codex-style inline @ / composer', () => {
  it('tokenizes leading /command and inline @Title mentions', () => {
    const segs = tokenizeComposerInline('/distill Compare @Swiss Hero Shot with layout', [sampleEntity])
    expect(segs).toEqual([
      { kind: 'slash', text: '/distill' },
      { kind: 'text', text: ' Compare ' },
      { kind: 'mention', text: '@Swiss Hero Shot' },
      { kind: 'text', text: ' with layout' },
    ])
    expect(hasInlineHighlights('Review @Swiss Hero Shot', [sampleEntity])).toBe(true)
    expect(hasInlineHighlights('plain prompt', [sampleEntity])).toBe(false)
  })

  it('renders inline mirror pills and deletes @Title atomically on Backspace', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    function Harness() {
      const ref = useRef<HTMLTextAreaElement>(null)
      const [val, setVal] = useState('Analyze @Swiss Hero Shot ')
      const [ents, setEnts] = useState<AttachedEntity[]>([sampleEntity])
      return (
        <QueryClientProvider client={qc}>
          <RichMentionComposer
            value={val}
            onChange={setVal}
            entities={ents}
            onEntities={setEnts}
            textareaRef={ref}
            onSubmit={vi.fn()}
            onSelectSlash={vi.fn()}
            testId="inline-test-input"
          />
          <div data-testid="ent-count">{ents.length}</div>
        </QueryClientProvider>
      )
    }

    render(<Harness />)
    expect(screen.getByTestId('composer-inline-mirror')).toBeInTheDocument()
    expect(screen.getByTestId('composer-inline-mention')).toHaveTextContent('@Swiss Hero Shot')

    const input = screen.getByTestId('inline-test-input') as HTMLTextAreaElement
    input.setSelectionRange(input.value.length, input.value.length)
    fireEvent.keyDown(input, { key: 'Backspace' })

    expect(input.value).toBe('Analyze ')
    expect(screen.getByTestId('ent-count')).toHaveTextContent('0')
  })

  it('renders slash highlight in ComposerInlineMirror', () => {
    render(<ComposerInlineMirror value="/prototype hero" entities={[]} scrollTop={0} />)
    expect(screen.getByTestId('composer-inline-slash')).toHaveTextContent('/prototype')
  })
})
