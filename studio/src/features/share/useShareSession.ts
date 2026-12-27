import { create } from 'zustand'

interface ShareSession {
  codes: Record<string, string>
  sites: Record<string, string>
  remember: (codeId: string, code: string) => void
  setSite: (seriesId: string, url: string) => void
}

/** What only this run of Studio knows. An access code is given out once, and the address of a share page is saved nowhere. */
export const useShareSession = create<ShareSession>()((set) => ({
  codes: {},
  sites: {},
  remember: (codeId, code) => set((was) => ({ codes: { ...was.codes, [codeId]: code } })),
  setSite: (seriesId, url) => set((was) => ({ sites: { ...was.sites, [seriesId]: url } })),
}))
