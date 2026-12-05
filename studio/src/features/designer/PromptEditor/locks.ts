import { Annotation, EditorState, RangeSetBuilder, type Extension } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { computeLockedRanges, extractOutline, type LockedRange } from './model'

/** Marks programmatic document syncs (reload / file switch) that bypass local editor locks. */
export const bypassLockAnnotation = Annotation.define<boolean>()

function rangesOverlap(fromA: number, toA: number, fromB: number, toB: number): boolean {
  if (fromA === toA) {
    // Point insertion inside locked range (inclusive of interior, exclusive of exact end boundary).
    return fromA >= fromB && fromA < toB
  }
  return fromA < toB && toA > fromB
}

function buildLockedLineDecorations(
  view: EditorView,
  lockedIds: readonly string[],
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  if (lockedIds.length === 0) return builder.finish()

  const text = view.state.doc.toString()
  const ranges = computeLockedRanges(extractOutline(text), lockedIds)
  if (ranges.length === 0) return builder.finish()

  const lineDeco = Decoration.line({ class: 'cm-weft-locked-line' })
  const markedStarts = new Set<number>()

  for (const r of ranges) {
    const startLine = view.state.doc.lineAt(Math.min(r.from, view.state.doc.length))
    const endPos = Math.max(r.from, Math.min(r.to - 1, view.state.doc.length))
    const endLine = view.state.doc.lineAt(endPos)
    for (let ln = startLine.number; ln <= endLine.number; ln += 1) {
      const line = view.state.doc.line(ln)
      if (!markedStarts.has(line.from)) {
        markedStarts.add(line.from)
        builder.add(line.from, line.from, lineDeco)
      }
    }
  }

  return builder.finish()
}

/**
 * Local-only section lock extension using CodeMirror EditorState.changeFilter.
 * Lock state lives exclusively in studio UI state and is NEVER written to disk.
 */
export function createSectionLocksExtension(
  lockedIds: readonly string[],
  onBlockedEdit?: () => void,
): Extension {
  if (lockedIds.length === 0) {
    return []
  }

  const filter = EditorState.changeFilter.of((tr) => {
    if (!tr.docChanged || tr.annotation(bypassLockAnnotation)) {
      return true
    }
    const text = tr.startState.doc.toString()
    const lockedRanges: LockedRange[] = computeLockedRanges(extractOutline(text), lockedIds)
    if (lockedRanges.length === 0) return true

    let blocked = false
    tr.changes.iterChangedRanges((fromA, toA) => {
      for (const lr of lockedRanges) {
        if (rangesOverlap(fromA, toA, lr.from, lr.to)) {
          blocked = true
        }
      }
    })

    if (blocked) {
      onBlockedEdit?.()
      return false
    }
    return true
  })

  const highlighter = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = buildLockedLineDecorations(view, lockedIds)
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildLockedLineDecorations(update.view, lockedIds)
        }
      }
    },
    { decorations: (v) => v.decorations },
  )

  return [filter, highlighter]
}
