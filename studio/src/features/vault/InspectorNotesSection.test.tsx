import { fireEvent, render, screen } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { InspectorNotesSection } from './InspectorNotesSection'

describe('InspectorNotesSection translation recovery', () => {
  it('shows retry while leaving the original note editor available', () => {
    setStudioLocale('en')
    const onRetry = vi.fn()
    render(
      <QueryClientProvider client={createStudioQueryClient()}>
        <InspectorNotesSection
        asset={{ id: 'asset-1', title: 'Reference', summary: '', note: '' } as never}
        readOnly={false}
        busyAi={false}
        translations={[]}
        translationsUnavailable
        onRetryTranslations={onRetry}
        bilingualView="original"
        onBilingualView={vi.fn()}
        summaryDraft=""
        onSummaryDraft={vi.fn()}
        onSummaryCommit={vi.fn()}
        noteDraft=""
        onNoteDraft={vi.fn()}
        onNoteCommit={vi.fn()}
        onSummarize={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('asset-inspector-translations-error')).toHaveTextContent('Translation data is unavailable right now.')
    fireEvent.click(screen.getByTestId('asset-inspector-translations-retry'))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('asset-inspector-note-textarea')).toBeInTheDocument()
  })
})
