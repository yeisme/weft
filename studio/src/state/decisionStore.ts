import { create } from 'zustand'
import type {
  AssetDecisionOverride,
  DecisionModelId,
  DecisionWeightPreset,
  PairwiseVote,
} from '../features/ai/decisionModels'

export const DECISION_OVERRIDES_STORAGE_KEY = 'weft-decision-overrides-v1'
const MAX_PK_SESSIONS = 12

export interface PairwiseSessionRecord {
  id: string
  assetIds: string[]
  modelId: DecisionModelId
  votes: PairwiseVote[]
  winnerId?: string
  updatedAt: string
}

interface PersistedDecisionState {
  overrides: Record<string, AssetDecisionOverride>
  pkSessions: PairwiseSessionRecord[]
}

export function decisionOverrideKey(assetId: string, modelId: DecisionModelId): string {
  return `${assetId}::${modelId}`
}

function isValidPreset(value: unknown): value is DecisionWeightPreset {
  return value === 'balanced' || value === 'velocity' || value === 'leverage' || value === 'safe'
}

function clampUserScore(score: number): number {
  if (!Number.isFinite(score)) return 50
  return Math.max(0, Math.min(100, Math.round(score)))
}

function sanitizeOverride(raw: unknown): AssetDecisionOverride | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const rawScores = obj.scores && typeof obj.scores === 'object' ? (obj.scores as Record<string, unknown>) : {}
  const scores: Record<string, number> = {}
  for (const [key, val] of Object.entries(rawScores)) {
    if (typeof val === 'number' && Number.isFinite(val)) {
      scores[key] = clampUserScore(val)
    }
  }
  return {
    scores,
    preset: isValidPreset(obj.preset) ? obj.preset : 'balanced',
    rationale: typeof obj.rationale === 'string' ? obj.rationale : '',
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  }
}

function sanitizePkSession(raw: unknown): PairwiseSessionRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  if (typeof obj.id !== 'string' || !Array.isArray(obj.assetIds)) return null
  const assetIds = obj.assetIds.filter((item): item is string => typeof item === 'string' && item.length > 0)
  if (assetIds.length < 2) return null
  const modelId: DecisionModelId =
    obj.modelId === 'google' || obj.modelId === 'ice' ? obj.modelId : 'jev'
  const votes: PairwiseVote[] = Array.isArray(obj.votes)
    ? obj.votes.filter(
        (v): v is PairwiseVote =>
          Boolean(v) &&
          typeof v === 'object' &&
          typeof (v as PairwiseVote).aId === 'string' &&
          typeof (v as PairwiseVote).bId === 'string' &&
          typeof (v as PairwiseVote).choice === 'string',
      )
    : []
  return {
    id: obj.id,
    assetIds,
    modelId,
    votes,
    winnerId: typeof obj.winnerId === 'string' ? obj.winnerId : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : new Date().toISOString(),
  }
}

export function loadPersistedDecisionState(): PersistedDecisionState {
  try {
    if (typeof localStorage === 'undefined') return { overrides: {}, pkSessions: [] }
    const raw = localStorage.getItem(DECISION_OVERRIDES_STORAGE_KEY)
    if (!raw) return { overrides: {}, pkSessions: [] }
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const overrides: Record<string, AssetDecisionOverride> = {}
    if (parsed.overrides && typeof parsed.overrides === 'object') {
      for (const [key, val] of Object.entries(parsed.overrides as Record<string, unknown>)) {
        const clean = sanitizeOverride(val)
        if (clean) overrides[key] = clean
      }
    }
    const pkSessions: PairwiseSessionRecord[] = Array.isArray(parsed.pkSessions)
      ? parsed.pkSessions
          .map(sanitizePkSession)
          .filter((item): item is PairwiseSessionRecord => item !== null)
          .slice(0, MAX_PK_SESSIONS)
      : []
    return { overrides, pkSessions }
  } catch {
    return { overrides: {}, pkSessions: [] }
  }
}

function persistDecisionState(state: PersistedDecisionState): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(DECISION_OVERRIDES_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

function assetSetSignature(ids: readonly string[]): string {
  return [...ids].sort().join('|')
}

export interface DecisionStoreState extends PersistedDecisionState {
  getOverride: (assetId: string, modelId: DecisionModelId) => AssetDecisionOverride | undefined
  setCriterionScore: (
    assetId: string,
    modelId: DecisionModelId,
    criterionKey: string,
    score: number,
  ) => void
  setWeightPreset: (
    assetId: string,
    modelId: DecisionModelId,
    preset: DecisionWeightPreset,
  ) => void
  setRationale: (assetId: string, modelId: DecisionModelId, rationale: string) => void
  setOverride: (
    assetId: string,
    modelId: DecisionModelId,
    override: Omit<AssetDecisionOverride, 'updatedAt'> & { updatedAt?: string },
  ) => void
  resetOverride: (assetId: string, modelId: DecisionModelId) => void
  savePkSession: (
    session: Omit<PairwiseSessionRecord, 'id' | 'updatedAt'> & { id?: string },
  ) => PairwiseSessionRecord
  getLatestPkSessionForAssets: (assetIds: readonly string[]) => PairwiseSessionRecord | undefined
  rehydrate: () => void
  clearAll: () => void
}

const initialState = loadPersistedDecisionState()

export const useDecisionStore = create<DecisionStoreState>((set, get) => ({
  overrides: initialState.overrides,
  pkSessions: initialState.pkSessions,

  getOverride: (assetId, modelId) => get().overrides[decisionOverrideKey(assetId, modelId)],

  setCriterionScore: (assetId, modelId, criterionKey, score) => {
    const key = decisionOverrideKey(assetId, modelId)
    const clamped = clampUserScore(score)
    set((s) => {
      const prev = s.overrides[key]
      const nextOverride: AssetDecisionOverride = {
        scores: { ...(prev?.scores ?? {}), [criterionKey]: clamped },
        preset: prev?.preset ?? 'balanced',
        rationale: prev?.rationale ?? '',
        updatedAt: new Date().toISOString(),
      }
      const overrides = { ...s.overrides, [key]: nextOverride }
      persistDecisionState({ overrides, pkSessions: s.pkSessions })
      return { overrides }
    })
  },

  setWeightPreset: (assetId, modelId, preset) => {
    const key = decisionOverrideKey(assetId, modelId)
    set((s) => {
      const prev = s.overrides[key]
      const nextOverride: AssetDecisionOverride = {
        scores: { ...(prev?.scores ?? {}) },
        preset,
        rationale: prev?.rationale ?? '',
        updatedAt: new Date().toISOString(),
      }
      const overrides = { ...s.overrides, [key]: nextOverride }
      persistDecisionState({ overrides, pkSessions: s.pkSessions })
      return { overrides }
    })
  },

  setRationale: (assetId, modelId, rationale) => {
    const key = decisionOverrideKey(assetId, modelId)
    set((s) => {
      const prev = s.overrides[key]
      const nextOverride: AssetDecisionOverride = {
        scores: { ...(prev?.scores ?? {}) },
        preset: prev?.preset ?? 'balanced',
        rationale,
        updatedAt: new Date().toISOString(),
      }
      const overrides = { ...s.overrides, [key]: nextOverride }
      persistDecisionState({ overrides, pkSessions: s.pkSessions })
      return { overrides }
    })
  },

  setOverride: (assetId, modelId, override) => {
    const key = decisionOverrideKey(assetId, modelId)
    const cleanScores: Record<string, number> = {}
    for (const [k, v] of Object.entries(override.scores)) {
      cleanScores[k] = clampUserScore(v)
    }
    set((s) => {
      const nextOverride: AssetDecisionOverride = {
        scores: cleanScores,
        preset: override.preset,
        rationale: override.rationale,
        updatedAt: override.updatedAt ?? new Date().toISOString(),
      }
      const overrides = { ...s.overrides, [key]: nextOverride }
      persistDecisionState({ overrides, pkSessions: s.pkSessions })
      return { overrides }
    })
  },

  resetOverride: (assetId, modelId) => {
    const key = decisionOverrideKey(assetId, modelId)
    set((s) => {
      if (!(key in s.overrides)) return s
      const overrides = { ...s.overrides }
      delete overrides[key]
      persistDecisionState({ overrides, pkSessions: s.pkSessions })
      return { overrides }
    })
  },

  savePkSession: (input) => {
    const record: PairwiseSessionRecord = {
      id: input.id ?? `pk-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      assetIds: [...input.assetIds],
      modelId: input.modelId,
      votes: input.votes.map((v) => ({ ...v })),
      winnerId: input.winnerId,
      updatedAt: new Date().toISOString(),
    }
    set((s) => {
      const filtered = s.pkSessions.filter((item) => item.id !== record.id)
      const pkSessions = [record, ...filtered].slice(0, MAX_PK_SESSIONS)
      persistDecisionState({ overrides: s.overrides, pkSessions })
      return { pkSessions }
    })
    return record
  },

  getLatestPkSessionForAssets: (assetIds) => {
    const target = assetSetSignature(assetIds)
    return get().pkSessions.find((session) => assetSetSignature(session.assetIds) === target)
  },

  rehydrate: () => {
    const loaded = loadPersistedDecisionState()
    set({ overrides: loaded.overrides, pkSessions: loaded.pkSessions })
  },

  clearAll: () => {
    persistDecisionState({ overrides: {}, pkSessions: [] })
    set({ overrides: {}, pkSessions: [] })
  },
}))
