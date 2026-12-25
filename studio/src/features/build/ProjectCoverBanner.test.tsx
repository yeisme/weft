import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CreatorProjectDTO } from '../../api/types.gen'
import { ProjectCoverBanner } from './ProjectCoverBanner'

const coverProject = (markdown_doc: string, withCover = true) => ({
  id: 'prj_cover',
  slug: 'cover-test',
  title: '封面测试',
  summary: '摘要',
  stage: 'building',
  markdown_doc,
  cover_asset_id: withCover ? 'ast_cover' : undefined,
  assets: withCover
    ? [{ asset_id: 'ast_cover', role: 'deliverable', position: 0, asset: { id: 'ast_cover', title: '封面', preview_url: '/cover.png', media_kind: 'image', blob: { mime: 'image/png', media_kind: 'image', preview: 'ready', size: 1 } } }]
    : [],
} as unknown as CreatorProjectDTO)

function renderBanner(project: CreatorProjectDTO, onDocFrontmatter = vi.fn()) {
  return render(
    <ProjectCoverBanner
      project={project}
      title={project.title}
      summary={project.summary ?? ''}
      readOnly={false}
      summaryOpen
      onTitleChange={() => undefined}
      onSummaryChange={() => undefined}
      onDocFrontmatter={onDocFrontmatter}
      onCoverAssetChange={() => undefined}
    />,
  )
}

describe('ProjectCoverBanner', () => {
  it('moves the picture with ArrowDown and writes cover_y', () => {
    const onDocFrontmatter = vi.fn()
    renderBanner(coverProject('---\ncover_y: 40\n---\n'), onDocFrontmatter)

    const reposition = screen.getByTestId('build-cover-reposition')
    fireEvent.click(reposition)
    fireEvent.keyDown(reposition, { key: 'ArrowDown' })
    expect(onDocFrontmatter).not.toHaveBeenCalled()

    fireEvent.click(reposition)
    expect(onDocFrontmatter).toHaveBeenCalledWith('cover_y', 45)
    expect((screen.getByTestId('build-cover-image') as HTMLImageElement).style.objectPosition).toBe('center 45%')
  })

  it('restores the original position when Escape cancels moving', () => {
    const onDocFrontmatter = vi.fn()
    renderBanner(coverProject('---\ncover_y: 40\n---\n'), onDocFrontmatter)

    const reposition = screen.getByTestId('build-cover-reposition')
    fireEvent.click(reposition)
    fireEvent.keyDown(reposition, { key: 'ArrowDown' })
    expect((screen.getByTestId('build-cover-image') as HTMLImageElement).style.objectPosition).toBe('center 45%')
    fireEvent.keyDown(reposition, { key: 'Escape' })
    expect((screen.getByTestId('build-cover-image') as HTMLImageElement).style.objectPosition).toBe('center 40%')
    expect(onDocFrontmatter).not.toHaveBeenCalled()
  })

  it('does not render an empty cover frame when there is no cover', () => {
    renderBanner(coverProject('---\n---\n', false))
    expect(screen.queryByTestId('build-cover-media')).toBeNull()
    expect(screen.getByTestId('build-cover-change')).toHaveTextContent('加封面')
  })
})
