import type { Extension } from '@codemirror/state'
import { RangeSetBuilder } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { extractTokens } from './model'

function buildTokenDecorations(
  view: EditorView,
  declaredNames: ReadonlySet<string>,
): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>()
  const text = view.state.doc.toString()
  const spans = extractTokens(text, declaredNames)

  for (const span of spans) {
    const isDeclared = span.state === 'declared'
    const deco = Decoration.mark({
      class: isDeclared
        ? 'cm-weft-token cm-weft-token-declared'
        : 'cm-weft-token cm-weft-token-undeclared',
      attributes: {
        'data-weft-token': span.name,
        title: isDeclared
          ? `Declared input "{{${span.name}}}" — click to inspect in Contract`
          : `Undeclared variable "{{${span.name}}}" — click to declare in Contract`,
      },
    })
    builder.add(span.from, span.to, deco)
  }

  return builder.finish()
}

export function createTokenChipsExtension(
  declaredNames: ReadonlySet<string>,
  onTokenClick?: (name: string) => void,
): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet

      constructor(view: EditorView) {
        this.decorations = buildTokenDecorations(view, declaredNames)
      }

      update(update: ViewUpdate) {
        if (update.docChanged || update.viewportChanged) {
          this.decorations = buildTokenDecorations(update.view, declaredNames)
        }
      }
    },
    {
      decorations: (v) => v.decorations,
    },
  )

  const clickHandler = EditorView.domEventHandlers({
    click(event) {
      if (!onTokenClick) return false
      const target = event.target as HTMLElement | null
      const tokenEl = target?.closest?.('[data-weft-token]') as HTMLElement | null
      const tokenName = tokenEl?.getAttribute('data-weft-token')
      if (tokenName) {
        onTokenClick(tokenName)
      }
      return false
    },
  })

  return [plugin, clickHandler]
}
