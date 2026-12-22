import { useEffect, useState } from 'react'
import type { AssetDTO, AssetStage } from '../../api/types.gen'
import type { StudioLocale } from '../../i18n'

export type DecisionModelId = 'jev' | 'google' | 'ice'
export type ActiveDecisionLens = DecisionModelId | 'none'
export type DecisionVerdict = 'go' | 'incubate' | 'archive'
export type DecisionWeightPreset = 'balanced' | 'velocity' | 'leverage' | 'safe'
export type PairwiseChoice = 'strong-a' | 'lean-a' | 'tie' | 'lean-b' | 'strong-b'
export type CaptureDetectedKind = 'url' | 'code' | 'thought' | 'file'
export type SmartCategoryKey =
  | 'inspiration'
  | 'web_reference'
  | 'code_snippet'
  | 'deep_note'
  | 'media_asset'

export interface DecisionCriterion {
  key: string
  label: string
  score: number
  baselineScore?: number
  weight: number
  hint: string
}

export interface AssetDecisionOverride {
  scores: Record<string, number>
  preset: DecisionWeightPreset
  rationale: string
  updatedAt: string
}

export interface DecisionEvaluation {
  modelId: DecisionModelId
  modelName: string
  modelSubtitle: string
  totalScore: number
  baselineTotalScore?: number
  preset?: DecisionWeightPreset
  rationale?: string
  isOverridden?: boolean
  verdict: DecisionVerdict
  verdictLabel: string
  priorityBadge?: string
  recommendedStage: AssetStage
  categoryKey: SmartCategoryKey
  categoryLabel: string
  suggestedTags: string[]
  nextAction: string
  criteria: DecisionCriterion[]
  summaryMarkdown: string
}

export interface PairwiseVote {
  aId: string
  bId: string
  choice: PairwiseChoice
  rationale?: string
}

export interface PairwiseRankEntry {
  id: string
  score: number
  wins: number
  ties: number
  losses: number
  rank: number
  weightPct: number
}

export interface PairwiseCycle {
  ids: [string, string, string]
}

export interface PairwiseRankingResult {
  rankings: PairwiseRankEntry[]
  completedPairs: number
  totalPairs: number
  cycles: PairwiseCycle[]
  consistencyRatio: number
  hasInconsistency: boolean
}

export interface CaptureAnalysisResult {
  detectedKind: CaptureDetectedKind
  detectedTab: 'local' | 'url' | 'thought'
  detectedLabel: string
  extractedUrl?: string
  extractedNote?: string
  detectedLanguage?: string
  suggestedTitle: string
  categoryKey: SmartCategoryKey
  categoryLabel: string
  suggestedTags: string[]
  evaluation: DecisionEvaluation
}

export const DECISION_MODEL_STORAGE_KEY = 'weft-decision-model'
export const DECISION_MODEL_EVENT = 'weft:decision-model-changed'

export const DECISION_MODEL_IDS: readonly DecisionModelId[] = ['jev', 'google', 'ice']
export const DECISION_WEIGHT_PRESET_IDS: readonly DecisionWeightPreset[] = [
  'balanced',
  'velocity',
  'leverage',
  'safe',
]

export const DECISION_WEIGHT_PRESETS: Record<
  DecisionModelId,
  Record<DecisionWeightPreset, Record<string, number>>
> = {
  jev: {
    balanced: { judgment: 0.35, evidence: 0.3, value: 0.35 },
    velocity: { judgment: 0.5, evidence: 0.25, value: 0.25 },
    leverage: { judgment: 0.25, evidence: 0.25, value: 0.5 },
    safe: { judgment: 0.25, evidence: 0.5, value: 0.25 },
  },
  google: {
    balanced: { signal: 0.25, impact: 0.3, reversibility: 0.2, leverage: 0.25 },
    velocity: { signal: 0.25, impact: 0.2, reversibility: 0.4, leverage: 0.15 },
    leverage: { signal: 0.15, impact: 0.35, reversibility: 0.1, leverage: 0.4 },
    safe: { signal: 0.3, impact: 0.15, reversibility: 0.4, leverage: 0.15 },
  },
  ice: {
    balanced: { impact: 0.4, confidence: 0.35, ease: 0.25 },
    velocity: { impact: 0.25, confidence: 0.25, ease: 0.5 },
    leverage: { impact: 0.55, confidence: 0.25, ease: 0.2 },
    safe: { impact: 0.2, confidence: 0.5, ease: 0.3 },
  },
}

export function getWeightPresetLabel(preset: DecisionWeightPreset, locale: StudioLocale): string {
  const isZh = locale === 'zh-CN'
  switch (preset) {
    case 'velocity':
      return isZh ? '速度' : 'Velocity'
    case 'leverage':
      return isZh ? '杠杆' : 'Leverage'
    case 'safe':
      return isZh ? '控险' : 'Safe'
    default:
      return isZh ? '均衡' : 'Balanced'
  }
}

export function isDecisionModelId(val: string | null | undefined): val is DecisionModelId {
  return val === 'jev' || val === 'google' || val === 'ice'
}

export function readStoredDecisionLens(): ActiveDecisionLens {
  try {
    const raw =
      typeof localStorage !== 'undefined' ? localStorage.getItem(DECISION_MODEL_STORAGE_KEY) : null
    if (isDecisionModelId(raw)) return raw
    return 'none'
  } catch {
    return 'none'
  }
}

export function resolveEvalModel(lens: ActiveDecisionLens): DecisionModelId {
  return lens === 'none' ? 'jev' : lens
}

export function setActiveDecisionLens(next: ActiveDecisionLens): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DECISION_MODEL_STORAGE_KEY, next)
    }
  } catch {
    // Ignore storage quota / sandbox restrictions.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<ActiveDecisionLens>(DECISION_MODEL_EVENT, { detail: next }))
  }
}

export function useDecisionModelSync(): {
  lens: ActiveDecisionLens
  evalModel: DecisionModelId
  setLens: (next: ActiveDecisionLens) => void
  setEvalModel: (next: DecisionModelId) => void
} {
  const [lens, setLensState] = useState<ActiveDecisionLens>(readStoredDecisionLens)

  useEffect(() => {
    if (typeof window === 'undefined') return
    const onCustom = (evt: Event) => {
      const detail = (evt as CustomEvent<ActiveDecisionLens>).detail
      if (detail === 'none' || isDecisionModelId(detail)) {
        setLensState(detail)
      } else {
        setLensState(readStoredDecisionLens())
      }
    }
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === DECISION_MODEL_STORAGE_KEY) setLensState(readStoredDecisionLens())
    }
    window.addEventListener(DECISION_MODEL_EVENT, onCustom)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(DECISION_MODEL_EVENT, onCustom)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const setLens = (next: ActiveDecisionLens) => {
    setLensState(next)
    setActiveDecisionLens(next)
  }

  return {
    lens,
    evalModel: resolveEvalModel(lens),
    setLens,
    setEvalModel: setLens,
  }
}

function clampScore(value: number): number {
  return Math.max(12, Math.min(98, Math.round(value)))
}

function detectLanguage(text: string): string {
  const trimmed = text.trim()
  const fence = /^```([a-zA-Z0-9_-]+)/.exec(trimmed)
  if (fence?.[1]) {
    const lang = fence[1].toLowerCase()
    if (lang === 'ts' || lang === 'tsx') return 'typescript'
    if (lang === 'js' || lang === 'jsx') return 'typescript'
    if (lang === 'sh' || lang === 'zsh') return 'bash'
    if (lang === 'py') return 'python'
    if (lang === 'md') return 'markdown'
    return lang
  }
  if (/^\s*[{[]/.test(trimmed) && /[}\]]\s*$/.test(trimmed)) {
    try {
      JSON.parse(trimmed)
      return 'json'
    } catch {
      // Not valid JSON; keep probing.
    }
  }
  if (/<!doctype\s+html|<html|<div\b|<svg\b/i.test(trimmed)) return 'html'
  if (/\b(?:package\s+\w+|func\s+(?:\([^)]+\)\s*)?\w+\s*\(|fmt\.)/.test(trimmed)) return 'go'
  if (/\b(?:def\s+\w+\s*\(|import\s+\w+\s+as\s+|from\s+\w+\s+import)\b/.test(trimmed)) return 'python'
  if (/\b(?:SELECT|INSERT\s+INTO|CREATE\s+TABLE|ALTER\s+TABLE)\b/i.test(trimmed)) return 'sql'
  if (/\b(?:export\s+(?:default\s+)?(?:function|const|interface|type)|import\s+.+\s+from\s+['"]|=>\s*\{)/.test(trimmed)) {
    return 'typescript'
  }
  if (/^#!\/bin\/(?:ba)?sh|^\$\s+\w+/m.test(trimmed)) return 'bash'
  if (/\{[\s\S]*:\s*[^;]+;[\s\S]*\}/.test(trimmed) && /[.#@][\w-]+\s*\{/.test(trimmed)) return 'css'
  return 'markdown'
}

function looksLikeCode(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  if (/^```/m.test(trimmed)) return true
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed)
      return true
    } catch {
      // fall through
    }
  }
  if (/<!doctype\s+html|<svg\b|<div\s+class/i.test(trimmed)) return true
  const codeSignals = [
    /\b(?:function|const|let|interface|type|export|import|return)\b/,
    /\b(?:func|package|struct)\b/,
    /\b(?:def|class|elif|lambda)\b/,
    /\b(?:SELECT|FROM|WHERE|JOIN)\b/i,
    /=>\s*[{(]/,
    /[{}();]\s*$/m,
  ]
  const hits = codeSignals.filter((re) => re.test(trimmed)).length
  return hits >= 2 || (hits >= 1 && trimmed.includes('\n') && /[;{}()]/.test(trimmed))
}

function extractUrlParts(text: string): { url: string; note?: string } | null {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  if (lines.length === 0) return null
  const first = lines[0]
  if (/^https?:\/\/\S+$/i.test(first)) {
    const rest = lines.slice(1).join('\n').trim()
    return { url: first, note: rest || undefined }
  }
  const inlineMatch = /^(https?:\/\/[^\s]+)\s+([\s\S]+)$/i.exec(text.trim())
  if (inlineMatch) {
    return { url: inlineMatch[1], note: inlineMatch[2].trim() || undefined }
  }
  return null
}

function deriveUrlTitle(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    const host = u.hostname.replace(/^www\./, '')
    const segments = u.pathname
      .split('/')
      .filter(Boolean)
      .slice(0, 2)
      .map((seg) => decodeURIComponent(seg).replace(/[-_]+/g, ' ').trim())
      .filter(Boolean)
    if (segments.length === 0) return host
    return `${host} · ${segments.join(' / ')}`.slice(0, 64)
  } catch {
    return rawUrl.slice(0, 64)
  }
}

function deriveSmartTitle(
  rawText: string,
  kind: CaptureDetectedKind,
  extractedUrl?: string,
  language?: string,
  locale: StudioLocale = 'zh-CN',
): string {
  if (kind === 'url' && extractedUrl) return deriveUrlTitle(extractedUrl)
  const trimmed = rawText.trim()
  if (!trimmed) {
    return kind === 'file'
      ? locale === 'zh-CN'
        ? '本地媒体素材'
        : 'Local Media Asset'
      : ''
  }
  if (kind === 'code') {
    const fnMatch =
      /(?:function|func|def|class|interface|type)\s+([A-Za-z_][A-Za-z0-9_]*)/.exec(trimmed)
    if (fnMatch?.[1]) return `${fnMatch[1]} (${language ?? 'code'})`
    const firstComment = trimmed
      .split(/\r?\n/)
      .map((l) => l.replace(/^(?:\/\/|#|--|\/\*|\*)\s*/, '').trim())
      .find((l) => l.length > 2 && !l.startsWith('```'))
    if (firstComment) return firstComment.slice(0, 52)
    return locale === 'zh-CN' ? `代码片段 (${language ?? 'code'})` : `Snippet (${language ?? 'code'})`
  }
  const firstLine = trimmed
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*•]\s*/, '').trim())
    .find(Boolean)
  return (firstLine ?? trimmed).slice(0, 56)
}

const KEYWORD_TAG_RULES: ReadonlyArray<{ re: RegExp; tag: string }> = [
  { re: /\b(?:figma|design|typography|layout|grid|ui|ux|swiss)\b|设计|排版|网格|视觉|交互/i, tag: 'design' },
  { re: /\b(?:ai|llm|agent|prompt|claude|gpt|gemini|model|mcp)\b|提示词|模型|智能体/i, tag: 'ai' },
  { re: /\b(?:react|typescript|golang|go|python|api|sql|css|html|component)\b|代码|前端|后端|架构/i, tag: 'engineering' },
  { re: /\b(?:product|roadmap|strategy|growth|pricing|metric|retention|heart)\b|产品|策略|增长|决策|指标/i, tag: 'product' },
  { re: /\b(?:research|paper|benchmark|study|evidence|data)\b|调研|论文|数据|评测/i, tag: 'research' },
  { re: /\b(?:inspiration|moodboard|reference|visual|color|palette)\b|灵感|参考|配色/i, tag: 'reference' },
  { re: /\b(?:video|audio|music|sound|podcast|animation|motion)\b|音频|视频|动效|声景/i, tag: 'media' },
]

function extractSmartTags(
  rawText: string,
  kind: CaptureDetectedKind,
  extractedUrl?: string,
  language?: string,
): string[] {
  const tags: string[] = []
  const push = (tag: string) => {
    const clean = tag.trim().toLowerCase().replace(/^#/, '')
    if (clean && !tags.includes(clean)) tags.push(clean)
  }

  if (kind === 'url' && extractedUrl) {
    try {
      const host = new URL(extractedUrl).hostname.replace(/^www\./, '').toLowerCase()
      if (host.includes('github.com')) push('github')
      else if (host.includes('figma.com')) push('design')
      else if (host.includes('arxiv.org')) push('research')
      else if (host.includes('youtube.com') || host.includes('bilibili.com')) push('video')
      else if (host.includes('linear.app') || host.includes('notion.so')) push('product')
    } catch {
      // ignore invalid URL
    }
    push('web')
  } else if (kind === 'code') {
    if (language && language !== 'markdown') push(language)
    push('code')
  } else if (kind === 'file') {
    push('media')
  }

  const inlineTags = rawText.match(/#([a-zA-Z0-9_\u4e00-\u9fff-]{2,20})/g) ?? []
  for (const raw of inlineTags.slice(0, 3)) push(raw)

  for (const rule of KEYWORD_TAG_RULES) {
    if (rule.re.test(rawText)) push(rule.tag)
  }

  if (tags.length === 0) {
    push(kind === 'thought' ? 'inspiration' : 'reference')
  }
  return tags.slice(0, 4)
}

function categoryLabel(key: SmartCategoryKey, locale: StudioLocale): string {
  const isZh = locale === 'zh-CN'
  switch (key) {
    case 'web_reference':
      return isZh ? '网页资料' : 'Web Reference'
    case 'code_snippet':
      return isZh ? '代码片段' : 'Code Snippet'
    case 'deep_note':
      return isZh ? '深度笔记' : 'Deep Note'
    case 'media_asset':
      return isZh ? '媒体素材' : 'Media Asset'
    default:
      return isZh ? '灵感参考' : 'Inspiration Ref'
  }
}

interface ScoreSignals {
  text: string
  hasUrl: boolean
  hasCode: boolean
  hasMedia: boolean
  fileCount: number
  tagCount: number
  rating?: number
  categoryKey: SmartCategoryKey
  suggestedTags: string[]
}

function computeSignals(s: ScoreSignals) {
  const text = s.text.trim()
  const len = text.length
  const lines = text ? text.split(/\r?\n/).filter((l) => l.trim().length > 0).length : 0
  const hasStructure = /(?:^#+\s|^[-*•\d.]+\s|->|=>|：|:)/m.test(text) || lines >= 3
  const hasNumbers = /\d+(?:\.\d+)?%?/.test(text)
  const hasGoalVerb =
    /\b(?:build|ship|design|test|improve|reduce|increase|launch|compare|evaluate|fix|prototype|strategy)\b|优化|推进|落地|验证|重构|对比|评估|方案|原型|目标|结论/i.test(
      text,
    )
  const hasReuseHint =
    /\b(?:template|pattern|system|framework|prompt|component|workflow|checklist|spec|guide)\b|模板|规范|系统|框架|提示词|组件|工作流|清单|复盘/i.test(
      text,
    )
  const hasUserSignal =
    /\b(?:user|creator|customer|feedback|retention|onboarding|adoption|task|latency|nps|heart)\b|用户|创作者|反馈|留存|体验|转化|场景|痛点/i.test(
      text,
    )
  const hasHighRisk =
    /\b(?:migration|breaking|schema|billing|security|irreversible|architecture|rewrite)\b|迁移|破坏性|安全|不可逆|底层重构|收费/i.test(
      text,
    )

  const judgment = clampScore(
    36 +
      (len >= 24 ? 14 : len > 0 ? 6 : 0) +
      (len >= 120 ? 12 : 0) +
      (hasGoalVerb ? 16 : 0) +
      (hasStructure ? 12 : 0) +
      (s.rating && s.rating >= 4 ? 10 : 0),
  )

  const evidence = clampScore(
    28 +
      (s.hasUrl ? 24 : 0) +
      (s.hasCode ? 22 : 0) +
      (s.hasMedia ? 20 : 0) +
      Math.min(12, s.fileCount * 6) +
      (hasNumbers ? 12 : 0) +
      (hasStructure ? 8 : 0) +
      Math.min(8, s.tagCount * 3),
  )

  const value = clampScore(
    34 +
      (hasReuseHint ? 22 : 0) +
      (s.hasCode ? 16 : 0) +
      (s.hasUrl ? 12 : 0) +
      (s.hasMedia ? 14 : 0) +
      (len >= 90 ? 12 : len >= 30 ? 6 : 0) +
      (s.rating ? s.rating * 3 : 0),
  )

  const signal = clampScore(
    34 +
      (hasUserSignal ? 24 : 0) +
      (s.hasUrl ? 12 : 0) +
      (hasGoalVerb ? 12 : 0) +
      (s.hasMedia ? 10 : 0) +
      (s.rating && s.rating >= 4 ? 10 : 0),
  )

  const impact = clampScore(
    35 +
      (hasGoalVerb ? 18 : 0) +
      (hasReuseHint ? 16 : 0) +
      (hasUserSignal ? 12 : 0) +
      (s.hasCode || s.hasUrl ? 10 : 0) +
      (len >= 100 ? 8 : 0),
  )

  const reversibility = clampScore(
    (hasHighRisk ? 42 : 78) +
      (s.hasCode ? -6 : 6) +
      (s.categoryKey === 'inspiration' || s.categoryKey === 'web_reference' ? 8 : 0),
  )

  const leverage = clampScore(
    32 +
      (hasReuseHint ? 24 : 0) +
      (s.hasCode ? 18 : 0) +
      (s.hasUrl ? 12 : 0) +
      (hasStructure ? 12 : 0) +
      Math.min(10, s.tagCount * 3),
  )

  const confidence = clampScore(
    34 +
      (s.hasUrl ? 18 : 0) +
      (s.hasCode ? 18 : 0) +
      (s.hasMedia ? 14 : 0) +
      (hasNumbers ? 12 : 0) +
      (hasStructure ? 10 : 0),
  )

  const ease = clampScore(
    68 +
      (s.categoryKey === 'web_reference' || s.categoryKey === 'media_asset' ? 14 : 0) +
      (s.categoryKey === 'code_snippet' ? 8 : 0) +
      (hasHighRisk ? -24 : 0) +
      (len > 500 ? -10 : 4),
  )

  return { judgment, evidence, value, signal, impact, reversibility, leverage, confidence, ease }
}

function buildScorecardMarkdown(
  ev: Omit<DecisionEvaluation, 'summaryMarkdown'>,
  locale: StudioLocale,
): string {
  const isZh = locale === 'zh-CN'
  const presetTag =
    ev.preset && ev.preset !== 'balanced' ? ` · ${getWeightPresetLabel(ev.preset, locale)}` : ''
  const header = `### ${ev.modelName} · ${ev.totalScore}/100 (${ev.verdictLabel}${ev.priorityBadge ? ` · ${ev.priorityBadge}` : ''}${presetTag})`
  const rows = ev.criteria.map((c) => {
    const delta =
      typeof c.baselineScore === 'number' && c.baselineScore !== c.score
        ? ` (${c.score > c.baselineScore ? '+' : ''}${c.score - c.baselineScore})`
        : ''
    return `- **${c.label}**: ${c.score}/100${delta} — ${c.hint}`
  })
  const rationaleLine = ev.rationale?.trim()
    ? [isZh ? `- **判断理由**：${ev.rationale.trim()}` : `- **Rationale**: ${ev.rationale.trim()}`]
    : []
  const footer = isZh
    ? `- **智能分类**：${ev.categoryLabel} · 推荐阶段：\`${ev.recommendedStage}\`\n- **下一步**：${ev.nextAction}`
    : `- **Category**: ${ev.categoryLabel} · Stage: \`${ev.recommendedStage}\`\n- **Next Action**: ${ev.nextAction}`
  return [header, ...rows, ...rationaleLine, footer].join('\n')
}

function buildCriterionHint(
  modelId: DecisionModelId,
  key: string,
  score: number,
  locale: StudioLocale,
): string {
  const isZh = locale === 'zh-CN'
  if (modelId === 'jev') {
    if (key === 'judgment') {
      return score >= 70
        ? isZh ? '目标与判断明确' : 'Clear thesis & intent'
        : isZh ? '可补充具体目标与取舍标准' : 'Add explicit goal or trade-off'
    }
    if (key === 'evidence') {
      return score >= 70
        ? isZh ? '具备链接/素材/结构化依据' : 'Backed by concrete refs or media'
        : isZh ? '建议附参考链接、数据或截图' : 'Attach source link, data, or media'
    }
    return score >= 70
      ? isZh ? '高复用资产，适合沉淀模板' : 'High reuse leverage across projects'
      : isZh ? '偏单次灵感，适合轻量归档' : 'Single-use spark; keep lightweight'
  }
  if (modelId === 'google') {
    if (key === 'signal') {
      return score >= 68
        ? isZh ? '贴近真实用户/创作者痛点' : 'Strong creator / user signal'
        : isZh ? '待验证真实场景需求' : 'Validate real user scenario'
    }
    if (key === 'impact') {
      return score >= 70
        ? isZh ? '具备显著体验或效率跃升潜力' : 'High workflow leverage potential'
        : isZh ? '渐进式优化，影响面适中' : 'Incremental improvement scope'
    }
    if (key === 'reversibility') {
      return score >= 62
        ? isZh ? '双向门决策，可快速小步实验' : 'Two-way door; fast safe experiment'
        : isZh ? '单向门决策，落地前需充分评审' : 'One-way door; review before committing'
    }
    return score >= 68
      ? isZh ? '可复用到多个项目或模板库' : 'Reusable across multiple deliverables'
      : isZh ? '局部适用，可先沉淀观察' : 'Local scope; incubate first'
  }
  if (key === 'impact') {
    return score >= 70
      ? isZh ? '对核心产出拉动明显' : 'High expected outcome lift'
      : isZh ? '中等收益，可组合推进' : 'Moderate lift; bundle if possible'
  }
  if (key === 'confidence') {
    return score >= 68
      ? isZh ? '依据充分，确定性较高' : 'Strong supporting evidence'
      : isZh ? '假设较多，建议补充验证' : 'Needs more evidence before scaling'
  }
  return score >= 68
    ? isZh ? '执行阻力小，可快速闭环' : 'Low friction; quick win'
    : isZh ? '实施复杂度较高，建议拆分' : 'Higher effort; split into milestones'
}

function buildOutcomeMeta(
  modelId: DecisionModelId,
  totalScore: number,
  criteria: readonly DecisionCriterion[],
  locale: StudioLocale,
): {
  verdict: DecisionVerdict
  verdictLabel: string
  priorityBadge?: string
  recommendedStage: AssetStage
  nextAction: string
} {
  const isZh = locale === 'zh-CN'
  const verdict: DecisionVerdict =
    totalScore >= 72 ? 'go' : totalScore >= 50 ? 'incubate' : 'archive'

  let priorityBadge: string | undefined
  if (modelId === 'google') {
    const revScore = criteria.find((c) => c.key === 'reversibility')?.score ?? 65
    priorityBadge =
      revScore >= 62
        ? isZh ? 'Type-2 可逆试错' : 'Type-2 Reversible'
        : isZh ? 'Type-1 高承诺评审' : 'Type-1 High-Commit'
  } else if (modelId === 'ice') {
    priorityBadge =
      totalScore >= 72
        ? isZh ? 'P0 · 立即排期' : 'P0 · Ship Now'
        : totalScore >= 50
          ? isZh ? 'P1 · 本周推进' : 'P1 · Queue Next'
          : isZh ? 'P2 · 备选池' : 'P2 · Backlog'
  }

  const verdictLabel =
    verdict === 'go'
      ? isZh ? '优先推进' : 'Prioritize'
      : verdict === 'incubate'
        ? isZh ? '沉淀观察' : 'Incubate'
        : isZh ? '归档备查' : 'Archive'

  const recommendedStage: AssetStage =
    verdict === 'go' ? 'building' : verdict === 'incubate' ? 'curated' : 'spark'

  const nextAction =
    verdict === 'go'
      ? isZh
        ? `进入「构建」阶段并关联到当前项目，用 @ 引用让 Agent 拆解行动清单。`
        : `Promote to Building stage, link to an active project, and @-mention in Agent to break down tasks.`
      : verdict === 'incubate'
        ? isZh
          ? `标记为「精选」并补全 1–2 个主题标签，与同类素材对比后再决定排期。`
          : `Mark as Curated with 1–2 topic tags and compare with related references before scheduling.`
        : isZh
          ? `暂存「灵感」收集箱，后续补充实证案例或具体目标后再复评。`
          : `Keep in Spark inbox and revisit once you add supporting evidence or a concrete goal.`

  return { verdict, verdictLabel, priorityBadge, recommendedStage, nextAction }
}

export function evaluateWithDecisionModel(
  signals: ScoreSignals,
  modelId: DecisionModelId,
  locale: StudioLocale = 'zh-CN',
): DecisionEvaluation {
  const isZh = locale === 'zh-CN'
  const sc = computeSignals(signals)
  const catLabel = categoryLabel(signals.categoryKey, locale)

  let modelName: string
  let modelSubtitle: string
  let criteria: DecisionCriterion[]
  let priorityBadge: string | undefined

  if (modelId === 'jev') {
    modelName = isZh ? 'JEV 决策模型' : 'JEV Decision Model'
    modelSubtitle = 'Judgment · Evidence · Value'
    criteria = [
      {
        key: 'judgment',
        label: isZh ? '判断清晰度' : 'Judgment',
        score: sc.judgment,
        weight: 0.35,
        hint:
          sc.judgment >= 70
            ? isZh
              ? '目标与判断明确'
              : 'Clear thesis & intent'
            : isZh
              ? '可补充具体目标与取舍标准'
              : 'Add explicit goal or trade-off',
      },
      {
        key: 'evidence',
        label: isZh ? '证据 / 参考密度' : 'Evidence',
        score: sc.evidence,
        weight: 0.3,
        hint:
          sc.evidence >= 70
            ? isZh
              ? '具备链接/素材/结构化依据'
              : 'Backed by concrete refs or media'
            : isZh
              ? '建议附参考链接、数据或截图'
              : 'Attach source link, data, or media',
      },
      {
        key: 'value',
        label: isZh ? '创作复用价值' : 'Value',
        score: sc.value,
        weight: 0.35,
        hint:
          sc.value >= 70
            ? isZh
              ? '高复用资产，适合沉淀模板'
              : 'High reuse leverage across projects'
            : isZh
              ? '偏单次灵感，适合轻量归档'
              : 'Single-use spark; keep lightweight',
      },
    ]
  } else if (modelId === 'google') {
    modelName = isZh ? 'Google 决策模型' : 'Google Decision Model'
    modelSubtitle = 'HEART · 10x Impact · Reversible Bet'
    const isReversible = sc.reversibility >= 62
    priorityBadge = isReversible
      ? isZh
        ? 'Type-2 可逆试错'
        : 'Type-2 Reversible'
      : isZh
        ? 'Type-1 高承诺评审'
        : 'Type-1 High-Commit'
    criteria = [
      {
        key: 'signal',
        label: isZh ? '用户信号 (HEART)' : 'User Signal',
        score: sc.signal,
        weight: 0.25,
        hint:
          sc.signal >= 68
            ? isZh
              ? '贴近真实用户/创作者痛点'
              : 'Strong creator / user signal'
            : isZh
              ? '待验证真实场景需求'
              : 'Validate real user scenario',
      },
      {
        key: 'impact',
        label: isZh ? '10x 影响力' : '10x Impact',
        score: sc.impact,
        weight: 0.3,
        hint:
          sc.impact >= 70
            ? isZh
              ? '具备显著体验或效率跃升潜力'
              : 'High workflow leverage potential'
            : isZh
              ? '渐进式优化，影响面适中'
              : 'Incremental improvement scope',
      },
      {
        key: 'reversibility',
        label: isZh ? '可逆性 / 低成本' : 'Reversibility',
        score: sc.reversibility,
        weight: 0.2,
        hint: isReversible
          ? isZh
            ? '双向门决策，可快速小步实验'
            : 'Two-way door; fast safe experiment'
          : isZh
            ? '单向门决策，落地前需充分评审'
            : 'One-way door; review before committing',
      },
      {
        key: 'leverage',
        label: isZh ? '复用杠杆' : 'Leverage',
        score: sc.leverage,
        weight: 0.25,
        hint:
          sc.leverage >= 68
            ? isZh
              ? '可复用到多个项目或模板库'
              : 'Reusable across multiple deliverables'
            : isZh
              ? '局部适用，可先沉淀观察'
              : 'Local scope; incubate first',
      },
    ]
  } else {
    modelName = isZh ? 'ICE 优先级模型' : 'ICE Priority Model'
    modelSubtitle = 'Impact · Confidence · Ease'
    criteria = [
      {
        key: 'impact',
        label: isZh ? '影响力 (Impact)' : 'Impact',
        score: sc.impact,
        weight: 0.4,
        hint:
          sc.impact >= 70
            ? isZh
              ? '对核心产出拉动明显'
              : 'High expected outcome lift'
            : isZh
              ? '中等收益，可组合推进'
              : 'Moderate lift; bundle if possible',
      },
      {
        key: 'confidence',
        label: isZh ? '信心度 (Confidence)' : 'Confidence',
        score: sc.confidence,
        weight: 0.35,
        hint:
          sc.confidence >= 68
            ? isZh
              ? '依据充分，确定性较高'
              : 'Strong supporting evidence'
            : isZh
              ? '假设较多，建议补充验证'
              : 'Needs more evidence before scaling',
      },
      {
        key: 'ease',
        label: isZh ? '落地效率 (Ease)' : 'Ease',
        score: sc.ease,
        weight: 0.25,
        hint:
          sc.ease >= 68
            ? isZh
              ? '执行阻力小，可快速闭环'
              : 'Low friction; quick win'
            : isZh
              ? '实施复杂度较高，建议拆分'
              : 'Higher effort; split into milestones',
      },
    ]
  }

  const totalScore = Math.round(
    criteria.reduce((sum, item) => sum + item.score * item.weight, 0),
  )

  const verdict: DecisionVerdict =
    totalScore >= 72 ? 'go' : totalScore >= 50 ? 'incubate' : 'archive'

  if (modelId === 'ice') {
    priorityBadge =
      totalScore >= 72
        ? isZh
          ? 'P0 · 立即排期'
          : 'P0 · Ship Now'
        : totalScore >= 50
          ? isZh
            ? 'P1 · 本周推进'
            : 'P1 · Queue Next'
          : isZh
            ? 'P2 · 备选池'
            : 'P2 · Backlog'
  }

  const verdictLabel =
    verdict === 'go'
      ? isZh
        ? '优先推进'
        : 'Prioritize'
      : verdict === 'incubate'
        ? isZh
          ? '沉淀观察'
          : 'Incubate'
        : isZh
          ? '归档备查'
          : 'Archive'

  const recommendedStage: AssetStage =
    verdict === 'go' ? 'building' : verdict === 'incubate' ? 'curated' : 'spark'

  const nextAction =
    verdict === 'go'
      ? isZh
        ? `进入「构建」阶段并关联到当前项目，用 @ 引用让 Agent 拆解行动清单。`
        : `Promote to Building stage, link to an active project, and @-mention in Agent to break down tasks.`
      : verdict === 'incubate'
        ? isZh
          ? `标记为「精选」并补全 1–2 个主题标签，与同类素材对比后再决定排期。`
          : `Mark as Curated with 1–2 topic tags and compare with related references before scheduling.`
        : isZh
          ? `暂存「灵感」收集箱，后续补充实证案例或具体目标后再复评。`
          : `Keep in Spark inbox and revisit once you add supporting evidence or a concrete goal.`

  const base = {
    modelId,
    modelName,
    modelSubtitle,
    totalScore,
    baselineTotalScore: totalScore,
    preset: 'balanced' as DecisionWeightPreset,
    rationale: '',
    isOverridden: false,
    verdict,
    verdictLabel,
    priorityBadge,
    recommendedStage,
    categoryKey: signals.categoryKey,
    categoryLabel: catLabel,
    suggestedTags: signals.suggestedTags,
    nextAction,
    criteria: criteria.map((c) => ({ ...c, baselineScore: c.score })),
  }

  return {
    ...base,
    summaryMarkdown: buildScorecardMarkdown(base, locale),
  }
}

export function evaluateWithOverrides(
  baseEval: DecisionEvaluation,
  override?: Partial<AssetDecisionOverride> | null,
  locale: StudioLocale = 'zh-CN',
): DecisionEvaluation {
  const preset: DecisionWeightPreset = override?.preset ?? baseEval.preset ?? 'balanced'
  const rationale = override?.rationale ?? baseEval.rationale ?? ''
  const rawWeights = DECISION_WEIGHT_PRESETS[baseEval.modelId][preset]
  const weightSum = baseEval.criteria.reduce((sum, c) => sum + (rawWeights[c.key] ?? c.weight), 0) || 1
  const overrideScores = override?.scores ?? {}

  let scoreChanged = false
  const criteria: DecisionCriterion[] = baseEval.criteria.map((c) => {
    const baselineScore = c.baselineScore ?? c.score
    const rawOverride = overrideScores[c.key]
    const liveScore =
      typeof rawOverride === 'number' && Number.isFinite(rawOverride)
        ? Math.max(0, Math.min(100, Math.round(rawOverride)))
        : baselineScore
    if (liveScore !== baselineScore) scoreChanged = true
    const weight = (rawWeights[c.key] ?? c.weight) / weightSum
    return {
      ...c,
      score: liveScore,
      baselineScore,
      weight,
      hint: buildCriterionHint(baseEval.modelId, c.key, liveScore, locale),
    }
  })

  const totalScore = Math.round(criteria.reduce((sum, item) => sum + item.score * item.weight, 0))
  const outcome = buildOutcomeMeta(baseEval.modelId, totalScore, criteria, locale)
  const isOverridden = scoreChanged || preset !== 'balanced' || rationale.trim().length > 0

  const nextBase = {
    ...baseEval,
    ...outcome,
    totalScore,
    baselineTotalScore: baseEval.baselineTotalScore ?? baseEval.totalScore,
    preset,
    rationale,
    isOverridden,
    criteria,
  }

  return {
    ...nextBase,
    summaryMarkdown: buildScorecardMarkdown(nextBase, locale),
  }
}

export function deriveRatingFromScore(totalScore: number): number {
  if (totalScore >= 85) return 5
  if (totalScore >= 72) return 4
  if (totalScore >= 55) return 3
  if (totalScore >= 35) return 2
  return 1
}

export function computeQuadrantCoords(evaluation: DecisionEvaluation): {
  value: number
  feasibility: number
} {
  const byKey = new Map(evaluation.criteria.map((c) => [c.key, c.score]))
  const get = (key: string) => byKey.get(key) ?? evaluation.totalScore
  if (evaluation.modelId === 'jev') {
    return {
      value: Math.round(get('value') * 0.55 + get('judgment') * 0.45),
      feasibility: Math.round(get('evidence')),
    }
  }
  if (evaluation.modelId === 'google') {
    return {
      value: Math.round(get('impact') * 0.55 + get('leverage') * 0.45),
      feasibility: Math.round(get('reversibility') * 0.55 + get('signal') * 0.45),
    }
  }
  return {
    value: Math.round(get('impact')),
    feasibility: Math.round(get('ease') * 0.55 + get('confidence') * 0.45),
  }
}

export function generatePairwisePairs(
  ids: readonly string[],
): Array<{ aId: string; bId: string }> {
  const pairs: Array<{ aId: string; bId: string }> = []
  for (let i = 0; i < ids.length; i += 1) {
    for (let j = i + 1; j < ids.length; j += 1) {
      pairs.push({ aId: ids[i], bId: ids[j] })
    }
  }
  return pairs
}

const PAIRWISE_RATIO: Record<PairwiseChoice, number> = {
  'strong-a': 5,
  'lean-a': 2.5,
  tie: 1,
  'lean-b': 1 / 2.5,
  'strong-b': 1 / 5,
}

const SAATY_RI: Record<number, number> = {
  3: 0.58,
  4: 0.9,
  5: 1.12,
  6: 1.24,
}

export function computePairwiseRanking(
  candidateIds: readonly string[],
  votes: readonly PairwiseVote[],
): PairwiseRankingResult {
  const uniqueIds = Array.from(new Set(candidateIds))
  const n = uniqueIds.length
  const totalPairs = (n * (n - 1)) / 2
  const indexOf = new Map(uniqueIds.map((id, idx) => [id, idx]))

  const matrix: number[][] = Array.from({ length: n }, () => Array.from({ length: n }, () => 1))
  const wins = new Array<number>(n).fill(0)
  const ties = new Array<number>(n).fill(0)
  const losses = new Array<number>(n).fill(0)
  const beats: Array<Set<number>> = Array.from({ length: n }, () => new Set<number>())
  const seenPairs = new Set<string>()

  for (const vote of votes) {
    const i = indexOf.get(vote.aId)
    const j = indexOf.get(vote.bId)
    if (i === undefined || j === undefined || i === j) continue
    const pairKey = i < j ? `${i}:${j}` : `${j}:${i}`
    const ratio = PAIRWISE_RATIO[vote.choice] ?? 1
    matrix[i][j] = ratio
    matrix[j][i] = 1 / ratio
    seenPairs.add(pairKey)
  }

  // Recompute tallies and strict directed win graph from deduplicated matrix entries
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      if (!seenPairs.has(`${i}:${j}`)) continue
      const r = matrix[i][j]
      if (r > 1.001) {
        wins[i] += 1
        losses[j] += 1
        beats[i].add(j)
      } else if (r < 0.999) {
        wins[j] += 1
        losses[i] += 1
        beats[j].add(i)
      } else {
        ties[i] += 1
        ties[j] += 1
      }
    }
  }

  const completedPairs = seenPairs.size
  const logMeans = uniqueIds.map((_, i) => {
    if (n <= 1) return 0
    let sumLog = 0
    for (let j = 0; j < n; j += 1) sumLog += Math.log(matrix[i][j])
    return sumLog / n
  })
  const geoMeans = logMeans.map((lm) => Math.exp(lm))
  const geoSum = geoMeans.reduce((a, b) => a + b, 0) || 1
  const weights = geoMeans.map((g) => g / geoSum)
  const maxLog = n > 1 ? ((n - 1) / n) * Math.log(5) : 1

  const unsorted: PairwiseRankEntry[] = uniqueIds.map((id, i) => ({
    id,
    score:
      completedPairs === 0
        ? 50
        : Math.max(4, Math.min(98, Math.round(50 + (logMeans[i] / maxLog) * 46))),
    wins: wins[i],
    ties: ties[i],
    losses: losses[i],
    rank: 1,
    weightPct: Math.round(weights[i] * 100),
  }))

  const rankings = [...unsorted]
    .sort((a, b) => b.score - a.score || b.wins - a.wins || a.losses - b.losses)
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }))

  // Detect 3-cycles (A > B > C > A)
  const cycles: PairwiseCycle[] = []
  const cycleKeys = new Set<string>()
  for (let i = 0; i < n; i += 1) {
    for (const j of beats[i]) {
      for (const k of beats[j]) {
        if (k !== i && beats[k].has(i)) {
          const triple = [i, j, k]
          const minIdx = triple.indexOf(Math.min(...triple))
          const rotated = [triple[minIdx], triple[(minIdx + 1) % 3], triple[(minIdx + 2) % 3]]
          const sig = rotated.join('>')
          if (!cycleKeys.has(sig)) {
            cycleKeys.add(sig)
            cycles.push({ ids: [uniqueIds[rotated[0]], uniqueIds[rotated[1]], uniqueIds[rotated[2]]] })
          }
        }
      }
    }
  }

  let consistencyRatio = 0
  if (n >= 3 && completedPairs >= 3) {
    let lambdaMax = 0
    for (let i = 0; i < n; i += 1) {
      let rowDot = 0
      for (let j = 0; j < n; j += 1) rowDot += matrix[i][j] * weights[j]
      lambdaMax += rowDot / (weights[i] || 1e-6)
    }
    lambdaMax /= n
    const ci = Math.max(0, (lambdaMax - n) / (n - 1))
    const ri = SAATY_RI[n] ?? 1.24
    consistencyRatio = Number((ci / ri).toFixed(3))
  }

  return {
    rankings,
    completedPairs,
    totalPairs,
    cycles,
    consistencyRatio,
    hasInconsistency: cycles.length > 0 || (completedPairs >= 3 && consistencyRatio > 0.15),
  }
}

export function buildDevilsAdvocatePrompt(
  asset: Pick<AssetDTO, 'id' | 'title' | 'summary' | 'note'>,
  evaluation: DecisionEvaluation,
  rationale: string,
  locale: StudioLocale = 'zh-CN',
): string {
  const isZh = locale === 'zh-CN'
  const safeTitle = asset.title.replace(/[\r\n[\]]+/g, ' ').trim() || asset.id
  const sorted = [...evaluation.criteria].sort((a, b) => b.score - a.score)
  const top = sorted[0]
  const low = sorted[sorted.length - 1]
  const scoreLine = evaluation.criteria.map((c) => `${c.label} ${c.score}`).join(' / ')
  const cleanRationale = rationale.trim()

  if (isZh) {
    return [
      `请扮演冷静犀利的「盲区质询者 (Devil's Advocate)」，针对 @[${safeTitle}](weft://asset/${asset.id}) 的 ${evaluation.modelName} 评估进行反向压力测试：`,
      `- 当前综合分：${evaluation.totalScore}/100（${evaluation.verdictLabel}），分项：${scoreLine}`,
      top ? `- 最高分维度：**${top.label} (${top.score})**${low && low.key !== top.key ? `；最弱项：${low.label} (${low.score})` : ''}` : '',
      cleanRationale ? `- 我的判断理由：「${cleanRationale}」` : '- 我尚未写下反证条件。',
      '请直接挑战：1) 我给最高分项可能隐含哪些乐观假设或盲区？2) 最可能导致此判断失效的反例/风险是什么？3) 给我 1 个 24 小时内可执行的最低成本证伪实验。',
    ]
      .filter(Boolean)
      .join('\n')
  }

  return [
    `Act as a sharp Devil's Advocate and stress-test my ${evaluation.modelName} evaluation of @[${safeTitle}](weft://asset/${asset.id}):`,
    `- Score: ${evaluation.totalScore}/100 (${evaluation.verdictLabel}) — ${scoreLine}`,
    top ? `- Highest-scored criterion: **${top.label} (${top.score})**${low && low.key !== top.key ? `; weakest: ${low.label} (${low.score})` : ''}` : '',
    cleanRationale ? `- My rationale: "${cleanRationale}"` : '- No explicit falsification condition written yet.',
    'Challenge me directly: 1) What optimistic assumptions hide behind my highest score? 2) What steel-man counterargument would flip this verdict? 3) Propose 1 low-cost 24h test to falsify my thesis before committing.',
  ]
    .filter(Boolean)
    .join('\n')
}

const DECISION_BLOCK_START = '<!-- weft-decision:start -->'
const DECISION_BLOCK_END = '<!-- weft-decision:end -->'

export function upsertDecisionSectionInNote(
  existingNote: string | undefined,
  summaryMarkdown: string,
): string {
  const block = `${DECISION_BLOCK_START}\n${summaryMarkdown.trim()}\n${DECISION_BLOCK_END}`
  const current = (existingNote ?? '').trim()
  if (!current) return block
  const startIdx = current.indexOf(DECISION_BLOCK_START)
  const endIdx = current.indexOf(DECISION_BLOCK_END)
  if (startIdx >= 0 && endIdx > startIdx) {
    const before = current.slice(0, startIdx).trimEnd()
    const after = current.slice(endIdx + DECISION_BLOCK_END.length).trimStart()
    return [before, block, after].filter(Boolean).join('\n\n')
  }
  return `${current}\n\n${block}`
}

export function buildDecisionMatrixMarkdown(
  candidates: readonly AssetDTO[],
  evaluations: ReadonlyMap<string, DecisionEvaluation>,
  pairwise: PairwiseRankingResult,
  votes: readonly PairwiseVote[],
  modelId: DecisionModelId,
  locale: StudioLocale = 'zh-CN',
): string {
  const isZh = locale === 'zh-CN'
  const byId = new Map(candidates.map((a) => [a.id, a]))
  const modelLabel = modelId.toUpperCase()
  const title = isZh
    ? `## 决策 PK 矩阵 · ${modelLabel} (${candidates.length} 项候选)`
    : `## Decision PK Matrix · ${modelLabel} (${candidates.length} candidates)`

  const ordered =
    pairwise.completedPairs > 0
      ? pairwise.rankings.map((entry) => ({
          asset: byId.get(entry.id)!,
          pk: entry,
          ev: evaluations.get(entry.id),
        }))
      : [...candidates]
          .sort((a, b) => (evaluations.get(b.id)?.totalScore ?? 0) - (evaluations.get(a.id)?.totalScore ?? 0))
          .map((asset, idx) => ({
            asset,
            pk: pairwise.rankings.find((r) => r.id === asset.id) ?? {
              id: asset.id,
              score: 50,
              wins: 0,
              ties: 0,
              losses: 0,
              rank: idx + 1,
              weightPct: Math.round(100 / Math.max(1, candidates.length)),
            },
            ev: evaluations.get(asset.id),
          }))

  const rows = ordered
    .filter((row) => Boolean(row.asset))
    .map((row, idx) => {
      const evScore = row.ev ? `${row.ev.totalScore}/100 (${row.ev.verdictLabel})` : '—'
      const pkCol =
        pairwise.completedPairs > 0
          ? isZh
            ? `PK ${row.pk.score} (${row.pk.wins}胜/${row.pk.ties}平/${row.pk.losses}负 · ${row.pk.weightPct}%)`
            : `PK ${row.pk.score} (${row.pk.wins}W/${row.pk.ties}T/${row.pk.losses}L · ${row.pk.weightPct}%)`
          : '—'
      const note = row.ev?.rationale?.trim() ? ` — ${row.ev.rationale.trim()}` : ''
      return `${idx + 1}. **${row.asset.title || row.asset.id}** · ${modelLabel} ${evScore} · ${pkCol}${note}`
    })

  const voteNotes = votes
    .filter((v) => v.rationale && v.rationale.trim())
    .map((v) => {
      const a = byId.get(v.aId)?.title || v.aId
      const b = byId.get(v.bId)?.title || v.bId
      return `- ${a} vs ${b}: ${v.rationale!.trim()}`
    })

  const parts = [title, rows.join('\n')]
  if (pairwise.hasInconsistency) {
    parts.push(
      isZh
        ? `> 提示：两两投票中存在环状偏好或一致性偏低（CR ${pairwise.consistencyRatio}），建议复核关键对决。`
        : `> Note: Pairwise votes contain a preference cycle or low consistency (CR ${pairwise.consistencyRatio}); revisit key matchups.`,
    )
  }
  if (voteNotes.length > 0) {
    parts.push(isZh ? `### 关键取舍记录\n${voteNotes.join('\n')}` : `### Key Trade-offs\n${voteNotes.join('\n')}`)
  }
  return parts.join('\n\n')
}

export function analyzeCaptureInput(
  rawText: string,
  fileCount: number,
  hasImage: boolean,
  modelId: DecisionModelId = 'jev',
  locale: StudioLocale = 'zh-CN',
): CaptureAnalysisResult {
  const isZh = locale === 'zh-CN'
  const trimmed = rawText.trim()
  const urlParts = extractUrlParts(trimmed)
  const isCode = !urlParts && looksLikeCode(trimmed)
  const hasFiles = fileCount > 0 || hasImage

  let detectedKind: CaptureDetectedKind
  let detectedTab: 'local' | 'url' | 'thought'
  let categoryKey: SmartCategoryKey
  let detectedLanguage: string | undefined

  if (hasFiles && !trimmed) {
    detectedKind = 'file'
    detectedTab = 'local'
    categoryKey = 'media_asset'
  } else if (urlParts) {
    detectedKind = 'url'
    detectedTab = 'url'
    categoryKey = 'web_reference'
  } else if (isCode) {
    detectedKind = 'code'
    detectedTab = 'local'
    categoryKey = 'code_snippet'
    detectedLanguage = detectLanguage(trimmed)
  } else if (hasFiles) {
    detectedKind = 'file'
    detectedTab = 'local'
    categoryKey = 'media_asset'
  } else {
    detectedKind = 'thought'
    detectedTab = 'thought'
    categoryKey =
      trimmed.length >= 110 || /(?:^#+\s|^[-*•\d.]+\s)/m.test(trimmed)
        ? 'deep_note'
        : 'inspiration'
  }

  const detectedLabel =
    detectedKind === 'url'
      ? isZh
        ? '链接剪藏'
        : 'Web Link'
      : detectedKind === 'code'
        ? isZh
          ? `代码片段 (${detectedLanguage ?? 'code'})`
          : `Code (${detectedLanguage ?? 'code'})`
        : detectedKind === 'file'
          ? isZh
            ? '本地文件 / 截图'
            : 'Local File / Image'
          : isZh
            ? '灵感笔记'
            : 'Note / Prompt'

  const suggestedTitle = deriveSmartTitle(
    trimmed,
    detectedKind,
    urlParts?.url,
    detectedLanguage,
    locale,
  )
  const suggestedTags = extractSmartTags(trimmed, detectedKind, urlParts?.url, detectedLanguage)

  const evaluation = evaluateWithDecisionModel(
    {
      text: trimmed,
      hasUrl: Boolean(urlParts),
      hasCode: detectedKind === 'code',
      hasMedia: hasFiles,
      fileCount: fileCount + (hasImage ? 1 : 0),
      tagCount: suggestedTags.length,
      categoryKey,
      suggestedTags,
    },
    modelId,
    locale,
  )

  return {
    detectedKind,
    detectedTab,
    detectedLabel,
    extractedUrl: urlParts?.url,
    extractedNote: urlParts?.note,
    detectedLanguage,
    suggestedTitle,
    categoryKey,
    categoryLabel: evaluation.categoryLabel,
    suggestedTags,
    evaluation,
  }
}

export function evaluateAssetDecision(
  asset: AssetDTO,
  modelId: DecisionModelId,
  locale: StudioLocale = 'zh-CN',
): DecisionEvaluation {
  const combinedText = [asset.title, asset.summary, asset.note, asset.excerpt]
    .filter(Boolean)
    .join('\n')
  const hasUrl = Boolean(asset.source_url)
  const isMedia =
    asset.blob?.media_kind === 'image' ||
    asset.blob?.media_kind === 'video' ||
    asset.blob?.media_kind === 'audio'
  const isCode = Boolean(asset.language && asset.language !== 'markdown') || looksLikeCode(combinedText)

  const categoryKey: SmartCategoryKey = hasUrl
    ? 'web_reference'
    : isCode
      ? 'code_snippet'
      : isMedia
        ? 'media_asset'
        : combinedText.length >= 110
          ? 'deep_note'
          : 'inspiration'

  const suggestedTags = extractSmartTags(
    combinedText,
    hasUrl ? 'url' : isCode ? 'code' : isMedia ? 'file' : 'thought',
    asset.source_url,
    asset.language,
  )

  return evaluateWithDecisionModel(
    {
      text: combinedText,
      hasUrl,
      hasCode: isCode,
      hasMedia: isMedia,
      fileCount: isMedia ? 1 : 0,
      tagCount: (asset.tags?.length ?? 0) + suggestedTags.length,
      rating: asset.rating,
      categoryKey,
      suggestedTags,
    },
    modelId,
    locale,
  )
}

export function buildMatrixFinalReviewPrompt(
  candidates: readonly AssetDTO[],
  evaluations: ReadonlyMap<string, DecisionEvaluation>,
  pairwise: PairwiseRankingResult,
  votes: readonly PairwiseVote[],
  modelId: DecisionModelId,
  locale: StudioLocale = 'zh-CN',
): string {
  const isZh = locale === 'zh-CN'
  const refs = candidates
    .map((a) => `@[${(a.title || a.id).replace(/[\r\n[\]]+/g, ' ').trim()}](weft://asset/${a.id})`)
    .join(isZh ? '、' : ', ')
  const md = buildDecisionMatrixMarkdown(candidates, evaluations, pairwise, votes, modelId, locale)
  return isZh
    ? `请作为终审评审官，综合以下 ${candidates.length} 项候选（${refs}）的决策矩阵与两两 PK 结果给出最终定夺与风险提醒：\n\n${md}`
    : `Act as a final decision reviewer for these ${candidates.length} candidates (${refs}) and challenge or confirm the winner:\n\n${md}`
}

export function buildDecisionAgentInstruction(
  modelId: DecisionModelId,
  locale: 'zh-CN' | 'en',
): string {
  const isZh = locale === 'zh-CN'
  if (modelId === 'jev') {
    return isZh
      ? '[决策框架：JEV 模型] 请按以下结构输出研判：\n1. 判断清晰度 (Judgment, 0-100)：核心主张与目标是否明确\n2. 证据密度 (Evidence, 0-100)：参考资料、数据与事实支撑\n3. 创作复用价值 (Value, 0-100)：长期杠杆与沉淀价值\n4. 综合结论（优先推进 Go / 沉淀观察 Incubate / 归档备查 Archive）及 2 条可执行下一步。'
      : '[Decision Lens: JEV Model] Structure your assessment with:\n1. Judgment Clarity (0-100): thesis & goal sharpness\n2. Evidence Density (0-100): concrete references, data & proof\n3. Reuse Value (0-100): long-term creator leverage\n4. Verdict (Go / Incubate / Archive) + 2 concrete next actions.'
  }
  if (modelId === 'google') {
    return isZh
      ? '[决策框架：Google 决策模型] 请结合 HEART 用户信号、10x 影响力、Type-1/Type-2 可逆性（双向门 vs 单向门）与复用杠杆给出 0-100 分维度评分、赌注分类与最小可验证实验建议。'
      : '[Decision Lens: Google Decision Model] Score 0-100 across HEART User Signal, 10x Impact, Reversibility (Type-1 vs Type-2 bet), and Reuse Leverage, then recommend the smallest reversible experiment.'
  }
  return isZh
    ? '[决策框架：ICE 优先级模型] 请按 Impact（影响力）、Confidence（信心度）、Ease（落地效率）分别给出 0-100 评分、综合优先级（P0/P1/P2）及最短落地路径。'
    : '[Decision Lens: ICE Priority Model] Score 0-100 across Impact, Confidence, and Ease, compute overall priority (P0/P1/P2), and outline the fastest path to ship.'
}
