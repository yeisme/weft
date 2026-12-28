import { create } from 'zustand'

/** Deleting for good asks first, and the question is the same wherever it comes from. */
export type Destroy = { all: true } | { assetIds: string[]; folderIds: string[]; name?: string }
export const useDestroyQuestion = create<{ asking: Destroy | null }>(() => ({ asking: null }))

export const askDestroy = (what: Destroy) => useDestroyQuestion.setState({ asking: what })
const emptyAll = () => askDestroy({ all: true })
export const useEmptyTrash = () => emptyAll
