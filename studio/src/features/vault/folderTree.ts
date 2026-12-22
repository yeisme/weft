import type { CollectionDTO } from '../../api/types.gen'

export interface FolderTreeNode {
  folder: CollectionDTO
  children: FolderTreeNode[]
  depth: number
  directCount: number
  recursiveCount: number
  subfolderCount: number
}

export interface FolderOption {
  value: string
  label: string
  pathLabel: string
  depth: number
}

function isManualFolder(col: CollectionDTO): boolean {
  return col.kind !== 'smart'
}

/** Builds a cycle-safe hierarchical forest from flat manual folder DTOs. */
export function buildFolderTree(collections: readonly CollectionDTO[]): FolderTreeNode[] {
  const manual = collections.filter(isManualFolder)
  const byId = new Map<string, CollectionDTO>()
  for (const col of manual) byId.set(col.id, col)

  const childrenMap = new Map<string, CollectionDTO[]>()
  const roots: CollectionDTO[] = []

  for (const col of manual) {
    const pid = (col.parent_id ?? '').trim()
    if (pid && pid !== col.id && byId.has(pid)) {
      const list = childrenMap.get(pid) ?? []
      list.push(col)
      childrenMap.set(pid, list)
    } else {
      roots.push(col)
    }
  }

  const placed = new Set<string>()
  const buildNode = (folder: CollectionDTO, depth: number, stack: Set<string>): FolderTreeNode => {
    placed.add(folder.id)
    const nextStack = new Set(stack)
    nextStack.add(folder.id)
    const rawKids = childrenMap.get(folder.id) ?? []
    const children: FolderTreeNode[] = []
    for (const kid of rawKids) {
      if (nextStack.has(kid.id)) continue
      children.push(buildNode(kid, depth + 1, nextStack))
    }
    const directCount = folder.item_count ?? folder.items?.length ?? 0
    const recursiveCount =
      directCount + children.reduce((acc, child) => acc + child.recursiveCount, 0)
    const subfolderCount =
      children.length + children.reduce((acc, child) => acc + child.subfolderCount, 0)
    return { folder, children, depth, directCount, recursiveCount, subfolderCount }
  }

  const forest: FolderTreeNode[] = roots.map((r) => buildNode(r, 0, new Set()))
  // Rescue any disconnected cyclic nodes so nothing silently disappears from UI.
  for (const col of manual) {
    if (!placed.has(col.id)) {
      forest.push(buildNode(col, 0, new Set()))
    }
  }
  return forest
}

/** Returns the ordered breadcrumb trail `[root, ..., parent, current]` for `folderId`. */
export function getFolderAncestors(
  collections: readonly CollectionDTO[],
  folderId: string,
): CollectionDTO[] {
  const byId = new Map<string, CollectionDTO>()
  for (const col of collections) {
    if (isManualFolder(col)) byId.set(col.id, col)
  }
  const chain: CollectionDTO[] = []
  const visited = new Set<string>()
  let cur = byId.get(folderId)
  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id)
    chain.unshift(cur)
    const pid = (cur.parent_id ?? '').trim()
    cur = pid ? byId.get(pid) : undefined
  }
  return chain
}

/** Returns ancestor IDs strictly above `folderId` (for auto-expanding the tree). */
export function getFolderAncestorIds(
  collections: readonly CollectionDTO[],
  folderId: string,
): string[] {
  const trail = getFolderAncestors(collections, folderId)
  return trail.slice(0, -1).map((c) => c.id)
}

/** Returns `folderId` plus all of its descendant folder IDs. */
export function getDescendantIds(
  collections: readonly CollectionDTO[],
  folderId: string,
): Set<string> {
  const byParent = new Map<string, string[]>()
  for (const col of collections) {
    if (!isManualFolder(col)) continue
    const pid = (col.parent_id ?? '').trim()
    if (!pid) continue
    const list = byParent.get(pid) ?? []
    list.push(col.id)
    byParent.set(pid, list)
  }
  const result = new Set<string>([folderId])
  const queue = [folderId]
  while (queue.length > 0) {
    const id = queue.shift()!
    for (const childId of byParent.get(id) ?? []) {
      if (!result.has(childId)) {
        result.add(childId)
        queue.push(childId)
      }
    }
  }
  return result
}

/** Direct child folders of `parentId` (use `''` for root folders). */
export function getDirectSubfolders(
  collections: readonly CollectionDTO[],
  parentId: string,
): CollectionDTO[] {
  const manual = collections.filter(isManualFolder)
  const validIds = new Set(manual.map((c) => c.id))
  const target = parentId.trim()
  return manual.filter((col) => {
    const pid = (col.parent_id ?? '').trim()
    if (!target) return !pid || !validIds.has(pid)
    return pid === target
  })
}

/** Returns true if `draggedId` can be moved under `targetParentId` (`''` = root) without cycles or no-ops. */
export function canReparentFolder(
  collections: readonly CollectionDTO[],
  draggedId: string,
  targetParentId: string,
): boolean {
  const src = collections.find((c) => c.id === draggedId && isManualFolder(c))
  if (!src) return false
  const nextParent = targetParentId.trim()
  const currentParent = (src.parent_id ?? '').trim()
  if (currentParent === nextParent) return false
  if (!nextParent) return true
  const blocked = getDescendantIds(collections, draggedId)
  return !blocked.has(nextParent)
}

/** Formats a folder's full slash-delimited breadcrumb path, e.g. `Brand / Motion`. */
export function getFolderBreadcrumbLabel(
  collections: readonly CollectionDTO[],
  folderId: string,
): string {
  const chain = getFolderAncestors(collections, folderId)
  return chain.map((c) => c.name).join(' / ')
}

/** Builds flat tree-ordered options suitable for CustomSelect, optionally excluding a subtree. */
export function buildFolderPathOptions(
  collections: readonly CollectionDTO[],
  excludeSubtreeOf?: string,
): FolderOption[] {
  const excluded = excludeSubtreeOf ? getDescendantIds(collections, excludeSubtreeOf) : null
  const forest = buildFolderTree(collections)
  const out: FolderOption[] = []

  const walk = (nodes: FolderTreeNode[], prefix: string[]) => {
    for (const node of nodes) {
      if (excluded?.has(node.folder.id)) continue
      const trail = [...prefix, node.folder.name]
      const indent = node.depth > 0 ? `${'  '.repeat(node.depth)}↳ ` : ''
      out.push({
        value: node.folder.id,
        label: `${indent}${node.folder.name}`,
        pathLabel: trail.join(' / '),
        depth: node.depth,
      })
      walk(node.children, trail)
    }
  }
  walk(forest, [])
  return out
}

/** Finds a FolderTreeNode by ID inside a built forest. */
export function findFolderTreeNode(
  forest: readonly FolderTreeNode[],
  folderId: string,
): FolderTreeNode | undefined {
  for (const node of forest) {
    if (node.folder.id === folderId) return node
    const nested = findFolderTreeNode(node.children, folderId)
    if (nested) return nested
  }
  return undefined
}
