export type WeftStage = 'spark' | 'idea' | 'curated' | 'building' | 'realized' | 'monetized'

/**
 * Unified stage color map shared by library assets (spark -> monetized) and build projects
 * (idea -> monetized). Grey until something happens to it, then cooler to warmer; no stage is ever red: red means trouble.
 */
export const STAGE_COLORS: Record<WeftStage, string> = {
  spark: 'var(--ink-3)',
  idea: 'var(--ink-3)',
  curated: 'var(--stage-curated)',
  building: 'var(--stage-building)',
  realized: 'var(--stage-realized)',
  monetized: 'var(--stage-monetized)',
}

export function getStageColor(stage: string | null | undefined): string {
  if (!stage) return 'var(--ink-3)'
  const key = stage.trim().toLowerCase() as WeftStage
  return STAGE_COLORS[key] ?? 'var(--ink-3)'
}
