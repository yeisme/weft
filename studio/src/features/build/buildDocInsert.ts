// A one-slot bridge from the Agent thread (right drawer, a different React subtree) to the document
// open in `/build`. The editor registers the way to append Markdown while it is mounted; the thread
// only needs to know whether a document is open (`useUIStore().activeBuildDocument`) and to call
// `insertIntoBuildDocument`. Keeping it a plain module (not store state) means the store never holds a
// function and the editor's own undo stack stays the single owner of every document change.

export type BuildDocInsertResult = 'inserted' | 'readonly' | 'unavailable'

type Inserter = (markdown: string) => BuildDocInsertResult

let current: { projectId: string; insert: Inserter } | null = null

/** Registers the open document's inserter; returns the unregister function (only removes its own entry). */
export function registerBuildDocInserter(projectId: string, insert: Inserter): () => void {
  const entry = { projectId, insert }
  current = entry
  return () => {
    if (current === entry) current = null
  }
}

/** Appends `markdown` to the open `/build` document (one undo step), or reports why it could not. */
export function insertIntoBuildDocument(markdown: string): BuildDocInsertResult {
  return current ? current.insert(markdown) : 'unavailable'
}
