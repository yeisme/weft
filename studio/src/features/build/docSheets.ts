import { create } from 'zustand'
import type { CreatorProjectDTO } from '../../api/types.gen'

interface DocSheets {
  /** A document is being started. */
  making: boolean
  /** The document somebody wants to delete, before they were asked. */
  deleting: Pick<CreatorProjectDTO, 'id' | 'title'> | null
}

const CLOSED: DocSheets = { making: false, deleting: null }

/** The side bar and the page open the same sheets, and the page draws them. */
export const useDocSheets = create<DocSheets>(() => CLOSED)
export const closeDocSheets = () => useDocSheets.setState(CLOSED)
