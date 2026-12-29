import { createContext, useContext, useState } from 'react'
import type { UiChoice, UiChoices } from './uiDocument'

export function useUiChoices() {
  const [choices, setChoices] = useState<UiChoices>({})
  return {
    choices,
    change: (key: string, next: UiChoice) => setChoices(prev => ({ ...prev, [key]: next })),
  }
}

export type UiDocumentState = ReturnType<typeof useUiChoices>
export const UiDocumentContext = createContext<{
  state: UiDocumentState
  streaming: boolean
  mode: 'document' | 'reply' | 'readonly'
  /** The page was given to somebody outside. There is no vault behind it, and nothing of the Studio to go to. */
  handedOut?: boolean
} | null>(null)

export const UiChoiceKey = createContext<string | null>(null)

/** Independent embeds such as compact canvas previews do not need a document-level snapshot. */
export function useUiChoice(): [UiChoice | undefined, (next: UiChoice) => void] {
  const scope = useContext(UiDocumentContext)
  const key = useContext(UiChoiceKey)
  const [local, setLocal] = useState<UiChoice>()
  return scope && key ? [scope.state.choices[key], next => scope.state.change(key, next)] : [local, setLocal]
}
