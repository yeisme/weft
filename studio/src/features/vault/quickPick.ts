export type QuickPick = 'folder' | 'tag'
export const QUICK_PICK = 'weft:quick-pick'

/** Opens the list of folders or of tags at what is picked, as the keys F and T do. */
export const quickPick = (what: QuickPick) => window.dispatchEvent(new CustomEvent<QuickPick>(QUICK_PICK, { detail: what }))
