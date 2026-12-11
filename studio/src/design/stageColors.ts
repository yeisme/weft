export type WeftStage = 'spark' | 'idea' | 'curated' | 'building' | 'realized' | 'monetized'

/**
 * Unified stage color map shared by library assets (spark -> monetized) and build projects
 * (idea -> monetized), per design system §2.7.
 */
export const STAGE_COLORS: Record<WeftStage, string> = {
  spark: 'var(--ink-3)',
  idea: 'var(--ink-3)',
  curated: '#5e6fb5',
  building: '#ab5a4a',
  realized: '#3a8753',
  monetized: '#bc7c40',
}

export function getStageColor(stage: string | null | undefined): string {
  if (!stage) return 'var(--ink-3)'
  const key = stage.trim().toLowerCase() as WeftStage
  return STAGE_COLORS[key] ?? 'var(--ink-3)'
}
