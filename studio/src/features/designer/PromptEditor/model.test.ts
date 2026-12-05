import { describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { bypassLockAnnotation, createSectionLocksExtension } from './locks'
import {
  extractOutline,
  extractTokens,
  reorderOutlineSection,
} from './model'
import { extractExtensionSnippets } from './SnippetPanel'

const SAMPLE_PROMPT = [
  '# Eikona Realtexture',
  '',
  'Lead paragraph with _underscore emphasis_ and trailing spaces  ',
  '',
  '## Identity lock',
  '',
  '* Bullet with star syntax: {{reference_face}}',
  '* Escaped literal: \\{\\{not_a_token\\}\\}',
  '',
  '```md',
  '## Not a real heading inside code fence',
  '```',
  '',
  '## Body-shape lock',
  '',
  'Body spec: {{body_shape}} and {{undeclared_var}}.',
  '',
  '## Camera',
  '',
  'Lens: {{camera}}',
].join('\n')

describe('PromptEditor source-first model & locks', () => {
  it('extracts ATX headings while skipping fenced code blocks', () => {
    const outline = extractOutline(SAMPLE_PROMPT)
    expect(outline.map((o) => ({ level: o.level, title: o.title }))).toEqual([
      { level: 1, title: 'Eikona Realtexture' },
      { level: 2, title: 'Identity lock' },
      { level: 2, title: 'Body-shape lock' },
      { level: 2, title: 'Camera' },
    ])
  })

  it('extracts declared and undeclared {{var}} spans while ignoring escaped placeholders', () => {
    const declared = new Set(['reference_face', 'body_shape', 'camera'])
    const spans = extractTokens(SAMPLE_PROMPT, declared)
    expect(spans.map((s) => ({ name: s.name, state: s.state }))).toEqual([
      { name: 'reference_face', state: 'declared' },
      { name: 'body_shape', state: 'declared' },
      { name: 'undeclared_var', state: 'undeclared' },
      { name: 'camera', state: 'declared' },
    ])
    for (const span of spans) {
      expect(SAMPLE_PROMPT.slice(span.from, span.to)).toBe(`{{${span.name}}}`)
    }
  })

  it('reorders sibling sections via byte-range swap with 100% lossless roundtrip', () => {
    // Move "## Identity lock" (index 1) down past "## Body-shape lock" (index 2)
    const movedDown = reorderOutlineSection(SAMPLE_PROMPT, 1, 'down')
    expect(movedDown).not.toBeNull()
    expect(movedDown!.newIndex).toBe(2)

    // Verify markdown quirks (_underscore_, * bullets, trailing double space) remain untouched!
    expect(movedDown!.text).toContain('_underscore emphasis_ and trailing spaces  ')
    expect(movedDown!.text).toContain('* Bullet with star syntax: {{reference_face}}')

    const outlineAfterDown = extractOutline(movedDown!.text)
    expect(outlineAfterDown.map((o) => o.title)).toEqual([
      'Eikona Realtexture',
      'Body-shape lock',
      'Identity lock',
      'Camera',
    ])

    // Move back up — MUST match original bytes bit-for-bit!
    const movedBackUp = reorderOutlineSection(movedDown!.text, 2, 'up')
    expect(movedBackUp).not.toBeNull()
    expect(movedBackUp!.text).toBe(SAMPLE_PROMPT)

    // Also test swapping with EOF section (no trailing newline) and returning losslessly
    const swapLastDown = reorderOutlineSection(SAMPLE_PROMPT, 2, 'down')
    expect(swapLastDown).not.toBeNull()
    const swapLastBack = reorderOutlineSection(swapLastDown!.text, 3, 'up')
    expect(swapLastBack?.text).toBe(SAMPLE_PROMPT)
  })

  it('blocks user edits inside locally locked sections via CM6 changeFilter without altering file', () => {
    const outline = extractOutline(SAMPLE_PROMPT)
    const lockedSection = outline[1] // "## Identity lock"
    const onBlocked = vi.fn()

    const state = EditorState.create({
      doc: SAMPLE_PROMPT,
      extensions: [createSectionLocksExtension([lockedSection.id], onBlocked)],
    })

    // Edit inside locked section MUST be rejected
    const blockedTr = state.update({
      changes: { from: lockedSection.from + 5, to: lockedSection.from + 10, insert: 'HACK' },
    })
    expect(blockedTr.state.doc.toString()).toBe(SAMPLE_PROMPT)
    expect(onBlocked).toHaveBeenCalledTimes(1)

    // Edit outside locked section (in "## Camera") MUST succeed
    const cameraSection = outline[3]
    const allowedTr = state.update({
      changes: { from: cameraSection.to, to: cameraSection.to, insert: '\nExtra line' },
    })
    expect(allowedTr.state.doc.toString()).toBe(`${SAMPLE_PROMPT}\nExtra line`)

    // Programmatic reload with bypassLockAnnotation MUST succeed
    const reloadTr = state.update({
      changes: { from: 0, to: state.doc.length, insert: '# Reloaded\n' },
      annotations: bypassLockAnnotation.of(true),
    })
    expect(reloadTr.state.doc.toString()).toBe('# Reloaded\n')
  })

  it('extracts read-only English snippets from realtexture_recipe and refsheet_spec extensions', () => {
    const snippets = extractExtensionSnippets({
      realtexture_recipe: {
        texture_fragments: [
          { id: 'skin_microstructure', 'zh-CN': '真实毛孔', en: 'visible pores, fine skin texture' },
        ],
        negative_blacklist: [
          { id: 'artificial_texture', 'zh-CN': '假质感', en: 'plastic skin, waxy skin' },
        ],
      },
      refsheet_spec: {
        canvas: '2048x1152 landscape, aspect 16:9',
        cross_panel_lock: ['identical camera height', 'identical foot baseline'],
      },
    })

    expect(snippets.map((s) => s.label)).toEqual([
      'skin_microstructure',
      'artificial_texture',
      'canvas',
      'cross_panel_lock (all)',
    ])
    expect(snippets[0].insertText).toBe('visible pores, fine skin texture')
  })
})
