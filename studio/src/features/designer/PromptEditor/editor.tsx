import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { Compartment, EditorState } from '@codemirror/state'
import {
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
} from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { bypassLockAnnotation, createSectionLocksExtension } from './locks'
import { createTokenChipsExtension } from './tokenChips'

export interface PromptEditorHandle {
  scrollToOffset: (offset: number) => void
  insertAtCursor: (snippet: string) => void
  applyTextTransaction: (nextText: string) => void
}

interface PromptEditorProps {
  value: string
  declaredNames: readonly string[]
  lockedSectionIds: readonly string[]
  readOnly?: boolean
  onChange: (nextValue: string) => void
  onTokenClick?: (tokenName: string) => void
  onBlockedEdit?: () => void
  onSaveShortcut?: () => void
}

const weftHighlight = HighlightStyle.define([
  { tag: tags.heading, fontWeight: '700', color: 'var(--text-primary)' },
  { tag: tags.strong, fontWeight: '600', color: 'var(--text-primary)' },
  { tag: tags.emphasis, fontStyle: 'italic', color: 'var(--text-secondary)' },
  { tag: tags.monospace, color: 'var(--info)' },
  { tag: tags.quote, color: 'var(--text-secondary)' },
  { tag: tags.list, color: 'var(--text-muted)' },
  { tag: tags.meta, color: 'var(--text-muted)' },
])

export const PromptEditor = forwardRef<PromptEditorHandle, PromptEditorProps>(
  function PromptEditor(
    {
      value,
      declaredNames,
      lockedSectionIds,
      readOnly = false,
      onChange,
      onTokenClick,
      onBlockedEdit,
      onSaveShortcut,
    },
    ref,
  ) {
    const containerRef = useRef<HTMLDivElement>(null)
    const viewRef = useRef<EditorView | null>(null)
    const tokenCompartment = useRef(new Compartment())
    const lockCompartment = useRef(new Compartment())
    const readOnlyCompartment = useRef(new Compartment())

    const callbacksRef = useRef({ onChange, onTokenClick, onBlockedEdit, onSaveShortcut })
    callbacksRef.current = { onChange, onTokenClick, onBlockedEdit, onSaveShortcut }

    useEffect(() => {
      const parent = containerRef.current
      if (!parent) return

      const declaredSet = new Set(declaredNames)
      const saveKeymap = keymap.of([
        {
          key: 'Mod-s',
          run: () => {
            callbacksRef.current.onSaveShortcut?.()
            return true
          },
        },
      ])

      const state = EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          highlightActiveLine(),
          drawSelection(),
          history(),
          EditorView.lineWrapping,
          markdown(),
          syntaxHighlighting(weftHighlight),
          saveKeymap,
          keymap.of([...defaultKeymap, ...historyKeymap]),
          tokenCompartment.current.of(
            createTokenChipsExtension(declaredSet, (name) =>
              callbacksRef.current.onTokenClick?.(name),
            ),
          ),
          lockCompartment.current.of(
            createSectionLocksExtension(lockedSectionIds, () =>
              callbacksRef.current.onBlockedEdit?.(),
            ),
          ),
          readOnlyCompartment.current.of([
            EditorState.readOnly.of(readOnly),
            EditorView.editable.of(!readOnly),
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              callbacksRef.current.onChange(update.state.doc.toString())
            }
          }),
        ],
      })

      const view = new EditorView({ state, parent })
      viewRef.current = view

      return () => {
        view.destroy()
        viewRef.current = null
      }
      // Mount CM6 once per editor instance; dynamic props reconfigure via Compartments.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    // Sync external document updates (file switch, reload, reorder) without losing raw bytes.
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      const currentDoc = view.state.doc.toString()
      if (currentDoc === value) return
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
        annotations: bypassLockAnnotation.of(true),
      })
    }, [value])

    // Reconfigure token chip decorations when declared contract inputs change.
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      const declaredSet = new Set(declaredNames)
      view.dispatch({
        effects: tokenCompartment.current.reconfigure(
          createTokenChipsExtension(declaredSet, (name) =>
            callbacksRef.current.onTokenClick?.(name),
          ),
        ),
      })
    }, [declaredNames])

    // Reconfigure local-only locks when UI lock state toggles.
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({
        effects: lockCompartment.current.reconfigure(
          createSectionLocksExtension(lockedSectionIds, () =>
            callbacksRef.current.onBlockedEdit?.(),
          ),
        ),
      })
    }, [lockedSectionIds])

    // Reconfigure read-only flag.
    useEffect(() => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({
        effects: readOnlyCompartment.current.reconfigure([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
      })
    }, [readOnly])

    useImperativeHandle(ref, () => ({
      scrollToOffset(offset: number) {
        const view = viewRef.current
        if (!view) return
        const pos = Math.max(0, Math.min(offset, view.state.doc.length))
        view.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 28 }),
        })
        view.focus()
      },
      insertAtCursor(snippet: string) {
        const view = viewRef.current
        if (!view || readOnly) return
        const { from, to } = view.state.selection.main
        view.dispatch({
          changes: { from, to, insert: snippet },
          selection: { anchor: from + snippet.length },
          scrollIntoView: true,
        })
        view.focus()
      },
      applyTextTransaction(nextText: string) {
        const view = viewRef.current
        if (!view || readOnly) return
        const current = view.state.doc.toString()
        if (current === nextText) return
        view.dispatch({
          changes: { from: 0, to: current.length, insert: nextText },
        })
      },
    }))

    return (
      <div
        ref={containerRef}
        data-testid="prompt-codemirror-editor"
        className="cm-weft-host h-full w-full overflow-hidden"
      />
    )
  },
)
