export interface SearchFilterState {
  stage: string
  media_kind: string
  source: string
  min_rating: number
  color: string
}

export const EMPTY_SEARCH_FILTERS: SearchFilterState = { stage: '', media_kind: '', source: '', min_rating: 0, color: '' }

export const countActiveSearchFilters = (filters: SearchFilterState): number => [filters.stage, filters.media_kind, filters.source, filters.min_rating > 0, filters.color].filter(Boolean).length
