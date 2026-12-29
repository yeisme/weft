import { useLayoutEffect, type RefObject } from 'react'

// A modal can open above another one or before a lazy floating surface has mounted.
// Update inert during layout so focus restoration in useFocusTrap can run synchronously.
const dialogs = new Set<HTMLElement>()
const floating = new Set<HTMLElement>()

function sync() {
  for (const layer of floating) {
    // A sheet hosted inside the layer (e.g. the phone model picker) must stay usable.
    layer.toggleAttribute('inert', [...dialogs].some((dialog) => !layer.contains(dialog)))
  }
}

export function useModalLayer(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const dialog = ref.current
    if (!open || !dialog) return
    dialogs.add(dialog)
    sync()
    return () => { dialogs.delete(dialog); sync() }
  }, [ref, open])
}

export function useYieldToModals(ref: RefObject<HTMLElement | null>, mounted: boolean) {
  useLayoutEffect(() => {
    const layer = ref.current
    if (!mounted || !layer) return
    floating.add(layer)
    sync()
    return () => { floating.delete(layer); layer.removeAttribute('inert') }
  }, [ref, mounted])
}
