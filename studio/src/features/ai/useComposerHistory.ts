import { useCallback, useEffect, useRef } from 'react'
import type { AttachedEntity } from './agentEntities'

export interface ComposerSnapshot {
  value: string
  entities: AttachedEntity[]
}

function sameSnapshot(a: ComposerSnapshot, b: ComposerSnapshot): boolean {
  if (a.value !== b.value || a.entities.length !== b.entities.length) return false
  for (let i = 0; i < a.entities.length; i += 1) {
    if (a.entities[i].kind !== b.entities[i].kind || a.entities[i].id !== b.entities[i].id ||
        a.entities[i].entityType !== b.entities[i].entityType || a.entities[i].inlineLabel !== b.entities[i].inlineLabel) {
      return false
    }
  }
  return true
}

/**
 * Atomic Undo/Redo history for Agent composers covering text edits, dragged-in assets,
 * `@` mentions, and `/` commands as unified `{ value, entities }` snapshots.
 */
export function useComposerHistory(
  value: string,
  entities: AttachedEntity[],
  onRestore: (snap: ComposerSnapshot) => void,
  composing = false,
) {
  const stackRef = useRef<ComposerSnapshot[]>([{ value, entities }])
  const indexRef = useRef(0)
  const restoringRef = useRef(false)

  useEffect(() => {
    if (composing) return
    if (restoringRef.current) {
      restoringRef.current = false
      return
    }
    const cur: ComposerSnapshot = { value, entities: [...entities] }
    const head = stackRef.current[indexRef.current]
    if (head && sameSnapshot(head, cur)) return
    const nextStack = stackRef.current.slice(0, indexRef.current + 1)
    nextStack.push(cur)
    if (nextStack.length > 50) nextStack.shift()
    stackRef.current = nextStack
    indexRef.current = nextStack.length - 1
  }, [value, entities, composing])

  const undo = useCallback((): boolean => {
    if (indexRef.current <= 0) return false
    indexRef.current -= 1
    const snap = stackRef.current[indexRef.current]
    if (!snap) return false
    restoringRef.current = true
    onRestore({ value: snap.value, entities: [...snap.entities] })
    return true
  }, [onRestore])

  const redo = useCallback((): boolean => {
    if (indexRef.current >= stackRef.current.length - 1) return false
    indexRef.current += 1
    const snap = stackRef.current[indexRef.current]
    if (!snap) return false
    restoringRef.current = true
    onRestore({ value: snap.value, entities: [...snap.entities] })
    return true
  }, [onRestore])

  return { undo, redo }
}
