import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { DocumentPropertiesPanel } from '../../components/markdown/DocumentPropertiesPanel'
import { convertSourceBlock } from '../../components/markdown/liveMarkdownBlocks'
import { MarkdownOutlineRail } from '../../components/markdown/MarkdownOutlineRail'
import { tableToCsv, tableToMarkdown } from '../../components/markdown/MarkdownTableBlock'
import { applyPropertyPreset } from '../../components/markdown/PropertyPresetMenu'
import { buildSlashItems } from '../../components/markdown/slashCatalog'
import { sanitizeHtmlMarkup, sanitizeSvg } from '../../components/markdown/svgSanitizer'
import { WeftMarkdown } from '../../components/markdown/WeftMarkdown'
import { WeftMarkdownCodeBlock } from '../../components/markdown/WeftMarkdownCodeBlock'
import { WikilinkChip } from '../../components/markdown/WikilinkChip'
import {
  parseFrontmatter,
  parseFrontmatterObject,
  setProperty,
  validateFrontmatterYaml,
} from '../../components/markdown/yamlFrontmatter'
import { formatTranslation } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { BuildExportModal, buildOutlineSummaryText, buildStandaloneHtmlDocument, stripYamlFrontmatter } from './BuildExportModal'
import { BuildFindReplaceBar, findDocumentMatches, replaceAllDocumentMatches } from './BuildFindReplaceBar'
import { DocScrollRegion } from './DocScrollRegion'
import { DocumentStatusBar } from './DocumentStatusBar'
import { diffLineWords } from './revisionDiff'
import { RevisionDiffView } from './RevisionDiffView'

describe('M20 Lane 1 Editor Features (1..15)', () => {
  it('1. yaml frontmatter upgrade parses multi-line, nested, escapes & preserves hidden keys', () => {
    const md = [
      '---',
      'icon: "🎨"',
      'cover_y: 42',
      'title: "Line 1\\nLine 2"',
      'summary: |',
      '  First line',
      '  Second line',
      'nested:',
      '  owner: alice',
      '---',
      '',
      '# Body',
    ].join('\n')

    expect(validateFrontmatterYaml(md)).toEqual({ valid: true, errors: [] })
    const obj = parseFrontmatterObject(md)
    expect(obj.title).toBe('Line 1\nLine 2')
    expect(obj.nested).toEqual({ owner: 'alice' })

    const parsed = parseFrontmatter(md)
    expect(parsed.properties.find((p) => p.key === 'icon')?.hidden).toBe(true)
    expect(parsed.properties.find((p) => p.key === 'cover_y')?.hidden).toBe(true)
    expect(parsed.properties.find((p) => p.key === 'summary')?.display).toContain('First line')

    const updated = setProperty(md, 'status', 'ready', 'text')
    expect(updated).toContain('icon: "🎨"')
    expect(updated).toContain('cover_y: 42')
    expect(updated).toContain('status: ready')
  })

  it('2. dompurify layers SVG & HTML markup sanitization', () => {
    const svgRes = sanitizeSvg('<svg viewBox="0 0 20 20"><script>alert(1)</script><circle cx="10" cy="10" r="5"/></svg>')
    expect(svgRes.ok).toBe(true)
    if (svgRes.ok) {
      expect(svgRes.svg).toContain('<circle')
      expect(svgRes.svg).not.toContain('script')
    }
    const cleanHtml = sanitizeHtmlMarkup('<p onclick="alert(1)">Hello</p><script>evil()</script>')
    expect(cleanHtml).toContain('<p>Hello</p>')
    expect(cleanHtml).not.toContain('script')
    expect(cleanHtml).not.toContain('onclick')
  })

  it('3. slash catalog includes /math, /svg, /ui, /table-3x3, /toc, /date, /video', () => {
    const tEn = (key: Parameters<typeof formatTranslation>[1], params?: Record<string, string | number>) =>
      formatTranslation('en', key, params)
    const items = buildSlashItems(tEn)
    const ids = items.map((i) => i.id)
    for (const expected of ['math', 'svg', 'ui', 'table-3x3', 'toc', 'date', 'video']) {
      expect(ids).toContain(expected)
    }
    const dateItem = items.find((i) => i.id === 'date')!
    expect(dateItem.run(() => '').snippet).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('4. BuildFindReplaceBar finds, navigates, and replaces via commitDoc', () => {
    const matches = findDocumentMatches('Alpha beta alpha', 'alpha', false)
    expect(matches).toHaveLength(2)
    expect(findDocumentMatches('Alpha beta alpha', 'alpha', true)).toHaveLength(1)
    expect(replaceAllDocumentMatches('Alpha beta alpha', 'alpha', 'gamma', false)).toEqual({
      next: 'gamma beta gamma',
      count: 2,
    })

    const onCommit = vi.fn()
    render(
      <BuildFindReplaceBar
        open
        initialReplaceOpen
        doc="Hello world, hello weft"
        readOnly={false}
        textareaRef={{ current: null }}
        onCommitDoc={onCommit}
        onClose={vi.fn()}
      />,
    )
    fireEvent.change(screen.getByTestId('build-find-input'), { target: { value: 'hello' } })
    expect(screen.getByTestId('build-find-count')).toHaveTextContent('1/2')
    fireEvent.click(screen.getByTestId('build-find-case-btn'))
    expect(screen.getByTestId('build-find-count')).toHaveTextContent('1/1')
    fireEvent.change(screen.getByTestId('build-replace-input'), { target: { value: 'hi' } })
    fireEvent.click(screen.getByTestId('build-replace-all'))
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('5. BuildExportModal strips frontmatter, builds standalone HTML, outline txt, and copies rich text', () => {
    const md = '---\ntitle: Demo\n---\n\n# Heading 1\n\nBody text'
    expect(stripYamlFrontmatter(md)).toBe('# Heading 1\n\nBody text')
    const html = buildStandaloneHtmlDocument('Demo', md)
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<h1>Demo</h1>')
    expect(html).toContain('<h1>Heading 1</h1>')
    const outline = buildOutlineSummaryText('Demo', md)
    expect(outline).toContain('- Heading 1')

    render(
      <BuildExportModal open title="Demo" slug="demo" markdown={md} onClose={vi.fn()} />,
    )
    expect(screen.getByTestId('build-export-modal')).toBeInTheDocument()
    expect(screen.getByTestId('build-export-download-md')).toBeInTheDocument()
    expect(screen.getByTestId('build-export-download-html')).toBeInTheDocument()
    expect(screen.getByTestId('build-export-download-outline')).toBeInTheDocument()
    expect(screen.getByTestId('build-export-copy-rich')).toBeInTheDocument()
  })

  it('6 & 9. renders dynamic [TOC] block and [^id] footnotes with jump controls', () => {
    const md = [
      '[TOC]',
      '',
      '# Intro',
      '',
      'Some claim[^1] here.',
      '',
      '## Details',
      '',
      '[^1]: Reference detail note.',
    ].join('\n')
    render(<WeftMarkdown content={md} />)
    expect(screen.getByTestId('md-toc-block')).toBeInTheDocument()
    expect(screen.getByTestId('md-toc-block')).toHaveTextContent('Intro')
    expect(screen.getByTestId('md-toc-block')).toHaveTextContent('Details')
    expect(screen.getByTestId('md-footnote-ref-1')).toBeInTheDocument()
    expect(screen.getByTestId('md-footnotes-block')).toHaveTextContent('Reference detail note.')
  })

  it('7. table copy CSV/MD helpers and code block soft-wrap toggle work', () => {
    expect(tableToCsv(['Name', 'Note'], [['A, B', 'ok']])).toBe('Name,Note\n"A, B",ok')
    expect(tableToMarkdown(['Name', 'Note'], [['A', 'ok']])).toBe('| Name | Note |\n| --- | --- |\n| A | ok |')

    render(<WeftMarkdownCodeBlock code={'const a = 1\nconst b = 2'} language="ts" />)
    const wrapBtn = screen.getByTestId('weft-code-wrap-btn')
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'false')
    fireEvent.click(wrapBtn)
    expect(wrapBtn).toHaveAttribute('aria-pressed', 'true')
  })

  it('8. DocScrollRegion renders reading progress hairline and DocumentStatusBar opens stats popover', () => {
    const qc = new QueryClient()
    render(
      <QueryClientProvider client={qc}>
        <DocScrollRegion scrollRef={{ current: null }}>
          <div>Body</div>
        </DocScrollRegion>
        <DocumentStatusBar
          doc={'# Hi\n- [x] Done\n- [ ] Todo\nHello world'}
          projectId="p1"
          linkedAssets={2}
          saveState="saved"
          outlineOpen={false}
          onToggleOutline={vi.fn()}
          backlinksOpen={false}
          onToggleBacklinks={vi.fn()}
        />
      </QueryClientProvider>,
    )
    expect(screen.getByTestId('doc-reading-progress')).toBeInTheDocument()
    fireEvent.click(screen.getByTestId('md-status-read-time'))
    expect(screen.getByTestId('md-status-details-popover')).toHaveTextContent('1/2')
  })

  it('10. WikilinkChip shows rich hover card with stage pill and tags from cache', async () => {
    const qc = new QueryClient()
    qc.setQueryData(queryKeys.projectsAll, {
      items: [
        {
          id: 'p1',
          slug: 'design-spec',
          title: 'Design Spec',
          stage: 'building',
          summary: 'Grid and typography rules',
          tags: ['ui', 'grid'],
          assets: [],
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-01T00:00:00Z',
        },
      ],
    })
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <WikilinkChip target="design-spec" label="Design Spec" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    fireEvent.focus(screen.getByTestId('weft-wikilink-design-spec'))
    const card = await screen.findByTestId('weft-wikilink-preview')
    expect(card).toHaveTextContent('Design Spec')
    expect(screen.getByTestId('weft-wikilink-stage')).toBeInTheDocument()
    expect(screen.getByTestId('weft-wikilink-tags')).toHaveTextContent('#ui')
  })

  it('11 & 12. Live block bullet conversion and YAML property presets work without overwriting', () => {
    expect(convertSourceBlock('Hello world', 0, 'bullet')).toBe('- Hello world')

    const existing = '---\nstatus: custom\n---\n\nBody'
    const applied = applyPropertyPreset(existing, 'article')
    expect(applied).toContain('status: custom')
    expect(applied).toContain('tags: [essay]')

    const onCommit = vi.fn()
    render(<DocumentPropertiesPanel doc="" onCommit={onCommit} />)
    fireEvent.click(screen.getByTestId('doc-properties-templates'))
    fireEvent.click(screen.getByTestId('doc-properties-preset-release'))
    expect(onCommit).toHaveBeenCalledTimes(1)
  })

  it('13. diffLineWords and RevisionDiffView changes-only toggle work', () => {
    const { removedSpans, addedSpans } = diffLineWords('hello old world', 'hello new world')
    expect(removedSpans.some((s) => s.kind === 'removed' && s.text.includes('old'))).toBe(true)
    expect(addedSpans.some((s) => s.kind === 'added' && s.text.includes('new'))).toBe(true)

    render(<RevisionDiffView from={'same\nold line'} to={'same\nnew line'} testId="rev" />)
    expect(screen.getAllByTestId('rev-line')).toHaveLength(3)
    fireEvent.click(screen.getByTestId('rev-changes-only'))
    expect(screen.getAllByTestId('rev-line')).toHaveLength(2)
  })

  it('14 & 15. MarkdownOutlineRail filters headings, shows task progress, and has jump top/bottom', () => {
    const container = document.createElement('div')
    container.innerHTML =
      '<h1 id="h-alpha">Alpha</h1><h2 id="h-beta">Beta</h2><input type="checkbox" checked /><input type="checkbox" />'
    container.scrollTo = vi.fn()
    render(
      <MarkdownOutlineRail
        scrollRef={{ current: container }}
        open
        onOpenChange={vi.fn()}
      />,
    )
    expect(screen.getByTestId('md-outline-tasks-progress')).toHaveTextContent('1/2')
    fireEvent.change(screen.getByTestId('md-outline-filter'), { target: { value: 'Beta' } })
    expect(screen.queryByText('Alpha')).toBeNull()
    expect(screen.getByText('Beta')).toBeInTheDocument()

    fireEvent.click(screen.getByTestId('md-outline-jump-top'))
    fireEvent.click(screen.getByTestId('md-outline-jump-bottom'))
    expect(container.scrollTo).toHaveBeenCalledTimes(2)
  })
})
