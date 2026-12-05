import { create } from 'zustand'

export interface DraftConflict {
  serverRevision: string
  origin: 'weft' | 'external'
  relPaths?: string[]
  detectedAt: number
}

export interface DraftEntry {
  fileKey: string
  repo: string
  pkg: string
  id: string
  relPath: string
  baseEtag: string
  baseText: string
  text: string
  updatedAt: number
  conflict?: DraftConflict
}

export function makeFileKey(repo: string, pkg: string, id: string, relPath: string): string {
  return `${repo}/${pkg}/${id}/${relPath}`
}

export function isDraftDirty(entry: DraftEntry | undefined): boolean {
  if (!entry) return false
  return entry.text !== entry.baseText
}

// --- IndexedDB persistence with graceful memory fallback (safe in jsdom/tests) ---
const DB_NAME = 'weft-studio-drafts'
const STORE_NAME = 'drafts'
const DB_VERSION = 1

const memoryFallback = new Map<string, DraftEntry>()

function hasIndexedDB(): boolean {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function'
}

function openDraftsDB(): Promise<IDBDatabase | null> {
  if (!hasIndexedDB()) return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'fileKey' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

async function persistDraftEntry(entry: DraftEntry): Promise<void> {
  memoryFallback.set(entry.fileKey, entry)
  const db = await openDraftsDB()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put(entry)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function deletePersistedDraft(fileKey: string): Promise<void> {
  memoryFallback.delete(fileKey)
  const db = await openDraftsDB()
  if (!db) return
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(fileKey)
      tx.oncomplete = () => resolve()
      tx.onerror = () => resolve()
    } catch {
      resolve()
    }
  })
}

async function loadAllPersistedDrafts(): Promise<DraftEntry[]> {
  const db = await openDraftsDB()
  if (!db) {
    return Array.from(memoryFallback.values())
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = tx.objectStore(STORE_NAME).getAll()
      req.onsuccess = () => resolve((req.result as DraftEntry[]) ?? [])
      req.onerror = () => resolve(Array.from(memoryFallback.values()))
    } catch {
      resolve(Array.from(memoryFallback.values()))
    }
  })
}

export interface DraftsState {
  drafts: Record<string, DraftEntry>
  hydrated: boolean
  openDraft: (params: {
    repo: string
    pkg: string
    id: string
    relPath: string
    etag: string
    content: string
  }) => DraftEntry
  updateDraft: (fileKey: string, text: string) => void
  markSaved: (fileKey: string, newEtag: string, savedText: string) => void
  discardDraft: (fileKey: string, nextServer?: { etag: string; content: string }) => void
  markConflictForSolution: (params: {
    repo: string
    pkg: string
    id: string
    serverRevision: string
    origin: 'weft' | 'external'
    relPaths?: string[]
  }) => string[]
  markFileConflict: (fileKey: string, serverRevision: string, origin?: 'weft' | 'external') => void
  clearConflict: (fileKey: string) => void
  hasAnyDirty: () => boolean
  getDirtyKeysForSolution: (repo: string, pkg: string, id: string) => string[]
  hydrateFromStorage: () => Promise<void>
  reset: () => void
}

export const useDraftsStore = create<DraftsState>((set, get) => ({
  drafts: {},
  hydrated: false,

  openDraft: ({ repo, pkg, id, relPath, etag, content }) => {
    const fileKey = makeFileKey(repo, pkg, id, relPath)
    const existing = get().drafts[fileKey]
    if (existing && isDraftDirty(existing)) {
      // Never silently overwrite an existing dirty draft!
      if (etag && existing.baseEtag && existing.baseEtag !== etag) {
        const flagged: DraftEntry = {
          ...existing,
          conflict: {
            serverRevision: etag,
            origin: 'external',
            relPaths: [relPath],
            detectedAt: Date.now(),
          },
        }
        set((s) => ({ drafts: { ...s.drafts, [fileKey]: flagged } }))
        void persistDraftEntry(flagged)
        return flagged
      }
      return existing
    }
    const fresh: DraftEntry = {
      fileKey,
      repo,
      pkg,
      id,
      relPath,
      baseEtag: etag,
      baseText: content,
      text: content,
      updatedAt: Date.now(),
    }
    set((s) => ({ drafts: { ...s.drafts, [fileKey]: fresh } }))
    return fresh
  },

  updateDraft: (fileKey, text) => {
    const current = get().drafts[fileKey]
    if (!current) return
    const updated: DraftEntry = {
      ...current,
      text,
      updatedAt: Date.now(),
    }
    set((s) => ({ drafts: { ...s.drafts, [fileKey]: updated } }))
    if (isDraftDirty(updated)) {
      void persistDraftEntry(updated)
    } else {
      void deletePersistedDraft(fileKey)
    }
  },

  markSaved: (fileKey, newEtag, savedText) => {
    const current = get().drafts[fileKey]
    if (!current) return
    const clean: DraftEntry = {
      ...current,
      baseEtag: newEtag,
      baseText: savedText,
      text: savedText,
      conflict: undefined,
      updatedAt: Date.now(),
    }
    set((s) => ({ drafts: { ...s.drafts, [fileKey]: clean } }))
    void deletePersistedDraft(fileKey)
  },

  discardDraft: (fileKey, nextServer) => {
    const current = get().drafts[fileKey]
    if (current && nextServer) {
      const resetEntry: DraftEntry = {
        ...current,
        baseEtag: nextServer.etag,
        baseText: nextServer.content,
        text: nextServer.content,
        conflict: undefined,
        updatedAt: Date.now(),
      }
      set((s) => ({ drafts: { ...s.drafts, [fileKey]: resetEntry } }))
    } else {
      set((s) => {
        const next = { ...s.drafts }
        delete next[fileKey]
        return { drafts: next }
      })
    }
    void deletePersistedDraft(fileKey)
  },

  markConflictForSolution: ({ repo, pkg, id, serverRevision, origin, relPaths }) => {
    const affected: string[] = []
    const currentDrafts = get().drafts
    const nextDrafts: Record<string, DraftEntry> = { ...currentDrafts }

    for (const [key, entry] of Object.entries(currentDrafts)) {
      if (entry.repo !== repo || entry.pkg !== pkg || entry.id !== id) continue
      if (!isDraftDirty(entry)) continue
      if (relPaths && relPaths.length > 0 && !relPaths.includes(entry.relPath)) {
        continue
      }
      affected.push(key)
      const flagged: DraftEntry = {
        ...entry,
        conflict: {
          serverRevision,
          origin,
          relPaths,
          detectedAt: Date.now(),
        },
      }
      nextDrafts[key] = flagged
      void persistDraftEntry(flagged)
    }

    if (affected.length > 0) {
      set({ drafts: nextDrafts })
    }
    return affected
  },

  markFileConflict: (fileKey, serverRevision, origin = 'external') => {
    const current = get().drafts[fileKey]
    if (!current) return
    const flagged: DraftEntry = {
      ...current,
      conflict: {
        serverRevision,
        origin,
        relPaths: [current.relPath],
        detectedAt: Date.now(),
      },
    }
    set((s) => ({ drafts: { ...s.drafts, [fileKey]: flagged } }))
    void persistDraftEntry(flagged)
  },

  clearConflict: (fileKey) => {
    const current = get().drafts[fileKey]
    if (!current || !current.conflict) return
    const cleared: DraftEntry = { ...current, conflict: undefined }
    set((s) => ({ drafts: { ...s.drafts, [fileKey]: cleared } }))
    if (isDraftDirty(cleared)) {
      void persistDraftEntry(cleared)
    }
  },

  hasAnyDirty: () => {
    return Object.values(get().drafts).some((entry) => isDraftDirty(entry))
  },

  getDirtyKeysForSolution: (repo, pkg, id) => {
    return Object.values(get().drafts)
      .filter((e) => e.repo === repo && e.pkg === pkg && e.id === id && isDraftDirty(e))
      .map((e) => e.fileKey)
  },

  hydrateFromStorage: async () => {
    const entries = await loadAllPersistedDrafts()
    set((s) => {
      const merged = { ...s.drafts }
      for (const entry of entries) {
        if (isDraftDirty(entry) && !merged[entry.fileKey]) {
          merged[entry.fileKey] = entry
        }
      }
      return { drafts: merged, hydrated: true }
    })
  },

  reset: () => {
    memoryFallback.clear()
    set({ drafts: {}, hydrated: false })
  },
}))

export function installBeforeUnloadGuard(): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = (event: BeforeUnloadEvent) => {
    if (useDraftsStore.getState().hasAnyDirty()) {
      event.preventDefault()
      event.returnValue = ''
    }
  }
  window.addEventListener('beforeunload', handler)
  return () => window.removeEventListener('beforeunload', handler)
}
