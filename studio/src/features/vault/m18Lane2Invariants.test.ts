/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest'

/**
 * Source text of every Lane 2 module, read at transform time so the guards also run under
 * `tsc` without Node typings.
 */
const SOURCES: Record<string, string> = {
  ...import.meta.glob('./**/*.tsx', { query: '?raw', eager: true, import: 'default' }),
  ...import.meta.glob('./**/*.ts', { query: '?raw', eager: true, import: 'default' }),
  ...import.meta.glob('../i18n/m18GalleryCopy.ts', { query: '?raw', eager: true, import: 'default' }),
}

interface SourceFile {
  path: string
  name: string
  text: string
}

const FILES: SourceFile[] = Object.entries(SOURCES)
  .filter(([path]) => !/\.test\.tsx?$/.test(path))
  .map(([path, text]) => ({ path, name: path.split('/').pop() ?? path, text: text as string }))

const NEW_FILES = [
  'LibraryColorRibbon.tsx',
  'PaperNoteCard.tsx',
  'CodeStageCard.tsx',
  'BookmarkCard.tsx',
  'DragStackGhost.ts',
  'LightboxFilmstrip.tsx',
  'LightboxChrome.tsx',
  'LightboxAmbient.tsx',
  'LightboxDocumentPane.tsx',
  'MobileAssetSheet.tsx',
  'AssetMediaCaption.tsx',
  'ColorSwatchCopy.tsx',
  'useLightboxShortcuts.ts',
  'cardHelpers.tsx',
  'colorFormat.ts',
  'dragPayload.ts',
  'cardTokens.ts',
  'clipboard.ts',
  'gridMetrics.ts',
  'AssetListView.tsx',
  'useSendAssetsToCanvas.ts',
  'useLibraryContextMenu.ts',
  'useLibraryPageData.ts',
  'LibraryLightboxHost.tsx',
  'LibraryOverlays.tsx',
  'CaptureTabFields.tsx',
  'useQuickCapture.ts',
  'InspectorNotesSection.tsx',
  'useAssetInspectorDraft.ts',
]

const byName = (name: string) => FILES.find((file) => file.name === name)?.text ?? ''
const linesOf = (text: string) => text.trimEnd().split('\n').length

describe('Lane 2 lease invariants (M18 Wave 1)', () => {
  it('has zero native <select>, zero #2563eb literals and zero /Users/ path leaks', () => {
    expect(FILES.length).toBeGreaterThan(40)
    for (const { path, text } of FILES) {
      expect(text, `<select> in ${path}`).not.toMatch(/<select[\s>]/)
      expect(text, `#2563eb in ${path}`).not.toMatch(/#2563eb/i)
      expect(text, `/Users/ leak in ${path}`).not.toContain('/Users/')
    }
  })

  it('keeps every non-test .tsx in the lease at or below 360 lines (hard cap 400)', () => {
    for (const { path, text } of FILES) {
      if (!path.endsWith('.tsx')) continue
      const lines = linesOf(text)
      expect(lines, `${path} has ${lines} lines`).toBeLessThanOrEqual(360)
      expect(lines, `${path} has ${lines} lines`).toBeLessThanOrEqual(400)
    }
  })

  it('keeps every new Lane 2 file at or below 220 lines', () => {
    for (const name of NEW_FILES) {
      const text = byName(name)
      expect(text.length, `missing ${name}`).toBeGreaterThan(0)
      expect(linesOf(text), `${name} has ${linesOf(text)} lines`).toBeLessThanOrEqual(220)
    }
  })

  it('reads shared swatches and stage colours instead of local colour arrays', () => {
    expect(byName('SmartFolderModal.tsx')).toContain("design/swatches")
    expect(byName('LibraryWelcomeCanvas.tsx')).toContain("design/swatches")
    expect(byName('AssetCardPreview.tsx')).toContain('getStageColor')
    expect(byName('AssetCardPreview.tsx')).not.toMatch(/#[0-9a-fA-F]{6}/)
    expect(byName('LibraryBatchDock.tsx')).toContain('useDockStack')
  })

  it('writes both drag payload MIME types and layers Quick Look (stage token on desktop, 65 on phones)', () => {
    const drag = byName('dragPayload.ts')
    expect(drag).toContain("application/x-weft-asset-id")
    expect(drag).toContain("'application/x-weft-asset-ids'")
    const lightbox = byName('AssetLightbox.tsx')
    expect(lightbox).toContain('z-[65]')
    expect(lightbox).toContain('z-[var(--z-lightbox-stage)]')
    expect(lightbox).not.toMatch(/\bz-50\b|z-\[(?:6[0-46-9]|7[0-9])\]/)
  })

  it('never swallows the tile focus ring and mounts the paper grain once on the Library canvas', () => {
    const tile = byName('AssetTile.tsx')
    expect(tile).not.toContain('focus:outline-none')
    expect(tile).toContain('focus-visible:ring-2')
    const page = byName('LibraryPage.tsx')
    expect(page.match(/className="[^"]*\bweft-paper\b[^"]*"/g)?.length).toBe(1)
  })
})
