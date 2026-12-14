import { QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { setStudioLocale } from '../../i18n'
import { createStudioQueryClient } from '../../state/queryClient'
import { AssetInspectorTags } from './AssetInspectorTags'

const listCollectionsMock = vi.fn()
const listProjectsMock = vi.fn()

vi.mock('../../api/endpoints/projects', () => ({
  addProjectAsset: vi.fn(),
  listProjects: (...args: unknown[]) => listProjectsMock(...args),
}))

vi.mock('../../api/endpoints/vault', () => ({
  addCollectionItem: vi.fn(),
  listCollections: (...args: unknown[]) => listCollectionsMock(...args),
}))

function renderTags() {
  return render(
    <QueryClientProvider client={createStudioQueryClient()}>
      <AssetInspectorTags
        assetId="asset-1"
        tagLabels={[]}
        suggestedTags={[]}
        readOnly={false}
        busyAi={false}
        onUpdateTags={vi.fn(async () => true)}
        onAutoTag={vi.fn(async () => undefined)}
        onDismissSuggestion={vi.fn()}
        onApplyAllSuggestions={vi.fn(async () => undefined)}
      />
    </QueryClientProvider>,
  )
}

describe('AssetInspectorTags catalog recovery', () => {
  beforeEach(() => {
    setStudioLocale('en')
    listCollectionsMock.mockReset()
    listProjectsMock.mockReset()
    listCollectionsMock.mockRejectedValue(new Error('folders unavailable'))
    listProjectsMock.mockRejectedValue(new Error('projects unavailable'))
  })

  it('keeps attachment selectors disabled and offers independent retries after catalog failures', async () => {
    renderTags()

    await waitFor(() => {
      expect(screen.getByText('Folders are unavailable right now.')).toBeInTheDocument()
      expect(screen.getByText('Projects are unavailable right now.')).toBeInTheDocument()
    })

    expect(screen.getByRole('combobox', { name: 'Add to folder…' })).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Attach to Build project…' })).toBeDisabled()

    fireEvent.click(screen.getByTestId('inspector-folders-retry'))
    fireEvent.click(screen.getByTestId('inspector-projects-retry'))
    await waitFor(() => {
      expect(listCollectionsMock).toHaveBeenCalledTimes(2)
      expect(listProjectsMock).toHaveBeenCalledTimes(2)
    })
  })
})
