export interface WeftUndoEventDetail {
  label: string
  undo: () => Promise<void> | void
  redo: () => Promise<void> | void
}

export function emitWeftUndo(detail: WeftUndoEventDetail): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<WeftUndoEventDetail>('weft:register-undo', { detail }))
}
