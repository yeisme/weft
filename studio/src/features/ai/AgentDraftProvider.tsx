import { type ReactNode } from 'react'
import { AgentDraftContext, useAgentDraftState } from './useAgentThreadDraft'

// Both composers are lazy and can unmount on navigation. Keep drafts only for this shell's lifetime.
export function AgentDraftProvider({ children }: { children: ReactNode }) {
  const state = useAgentDraftState()
  return <AgentDraftContext.Provider value={state}>{children}</AgentDraftContext.Provider>
}
