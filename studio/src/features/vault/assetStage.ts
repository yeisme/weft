import type { AssetStage } from '../../api/types.gen'

/** The way of an asset, from a find to something that was delivered. */
export const ASSET_STAGE_FLOW: readonly AssetStage[] = ['spark', 'curated', 'building', 'realized', 'monetized']

export function getNextAssetStage(stage: AssetStage): AssetStage | null {
  const at = ASSET_STAGE_FLOW.indexOf(stage)
  return at < 0 ? null : (ASSET_STAGE_FLOW[at + 1] ?? null)
}
