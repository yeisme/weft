import type { AssetDTO } from '../../../api/types.gen'

/** Asks the library to lay out what is loose, one thing after the other. */
export const SORT_LOOSE_EVENT = 'weft:sort-loose'

/** It came in, lies in no folder, and nobody said yet that it is fine like that. */
export const isLoose = (asset: AssetDTO): boolean => asset.stage === 'spark' && !asset.collection_ids?.length
