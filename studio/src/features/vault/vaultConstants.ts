import type {
  AssetDTO,
  AssetKind,
  AssetRights,
  AssetSensitivity,
  AssetSlot,
  AssetViewID,
  LinkPurpose,
  QAStatus,
} from '../../api/types.gen'

export type SlotAlphaRequirement = 'requires_alpha' | 'requires_opaque' | 'prefer_alpha' | 'preview'

export type BindingRole =
  | 'identity_source'
  | 'body_source'
  | 'surface_coat_source'
  | 'wardrobe_source'
  | 'accessory_source'
  | 'extension_source'
  | 'object_source'
  | 'environment_source'
  | 'style_source'
  | 'preview_source'

export interface SlotSpec {
  readonly id: AssetSlot
  readonly label: string
  readonly shortLabel: string
  readonly description: string
  readonly alphaRequirement: SlotAlphaRequirement
  readonly defaultBindingRole: BindingRole
  readonly canonical: boolean
}

export const CANONICAL_SLOTS: readonly SlotSpec[] = [
  {
    id: 'head_core',
    label: 'Head Core',
    shortLabel: 'head_core',
    description: 'Bald head identity & cranial geometry (transparent RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'identity_source',
    canonical: true,
  },
  {
    id: 'body_core',
    label: 'Body Core',
    shortLabel: 'body_core',
    description: 'Body proportion, limbs & topology (transparent RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'body_source',
    canonical: true,
  },
  {
    id: 'surface_coat',
    label: 'Surface Coat',
    shortLabel: 'surface_coat',
    description: 'Hair, fur, or scales replaceable surface layer (RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'surface_coat_source',
    canonical: true,
  },
  {
    id: 'wearable',
    label: 'Wearable',
    shortLabel: 'wearable',
    description: 'Single garment, footwear, or armor piece (RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'wardrobe_source',
    canonical: true,
  },
  {
    id: 'accessory',
    label: 'Accessory',
    shortLabel: 'accessory',
    description: 'Individual jewelry, sash, brooch, or prop worn (RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'accessory_source',
    canonical: true,
  },
  {
    id: 'extension_part',
    label: 'Extension Part',
    shortLabel: 'extension_part',
    description: 'Horns, wings, tails, or modular attachments (RGBA)',
    alphaRequirement: 'requires_alpha',
    defaultBindingRole: 'extension_source',
    canonical: true,
  },
  {
    id: 'semantic_object',
    label: 'Semantic Object',
    shortLabel: 'semantic_object',
    description: 'Standalone interactive prop or held object (default RGBA)',
    alphaRequirement: 'prefer_alpha',
    defaultBindingRole: 'object_source',
    canonical: true,
  },
  {
    id: 'environment_shell',
    label: 'Environment Shell',
    shortLabel: 'environment_shell',
    description: 'Empty architectural/terrain scene shell (100% opaque)',
    alphaRequirement: 'requires_opaque',
    defaultBindingRole: 'environment_source',
    canonical: true,
  },
  {
    id: 'preview',
    label: 'Preview',
    shortLabel: 'preview',
    description: 'Non-canonical layer or harmonized check (canonical=false)',
    alphaRequirement: 'preview',
    defaultBindingRole: 'preview_source',
    canonical: false,
  },
] as const

export interface ViewSpec {
  readonly id: AssetViewID
  readonly label: string
  readonly shortLabel: string
}

export const CANONICAL_VIEWS: readonly ViewSpec[] = [
  { id: 'detail_front', label: 'Detail Front', shortLabel: 'Front' },
  { id: 'front_left_three_quarter', label: 'Front-Left 3/4', shortLabel: 'FL 3/4' },
  { id: 'left_profile', label: 'Left Profile', shortLabel: 'Left 90°' },
  { id: 'back', label: 'Back', shortLabel: 'Back 180°' },
  { id: 'right_profile', label: 'Right Profile', shortLabel: 'Right 90°' },
  { id: 'front_right_three_quarter', label: 'Front-Right 3/4', shortLabel: 'FR 3/4' },
] as const

export const ASSET_KINDS: readonly AssetKind[] = [
  'reference',
  'slot',
  'style_anchor',
  'pose',
  'audio_sample',
  'render',
] as const

export const ASSET_RIGHTS: readonly AssetRights[] = [
  'user-private',
  'internal',
  'public-eval',
  'licensed',
] as const

export const ASSET_SENSITIVITIES: readonly AssetSensitivity[] = [
  'normal',
  'personal',
  'restricted',
] as const

export const QA_STATUSES: readonly QAStatus[] = ['pending', 'approved', 'rejected'] as const

export const LINK_PURPOSES: readonly LinkPurpose[] = [
  'cover',
  'example',
  'reference_binding',
  'fixture_visual',
] as const

/**
 * Canonical modular-visual-assets-v2 trait universe.
 * Strict policy invariant: ANY trait not explicitly listed in `inherit` is emitted in `forbid`
 * (undeclared = forbid, modular-visual-assets-v2.md §132).
 */
export const BINDING_TRAITS = [
  'face',
  'head_geometry',
  'scalp_interface',
  'hairline',
  'hairstyle',
  'expression',
  'makeup',
  'body_identity',
  'body_proportion',
  'wardrobe',
  'accessories',
  'silhouette',
  'material',
  'color_regions',
  'lighting',
  'background',
  'style_constraints',
] as const

export type BindingTrait = (typeof BINDING_TRAITS)[number]

export const BINDING_ROLE_LABELS: Record<BindingRole, string> = {
  identity_source: 'identity_source',
  body_source: 'body_source',
  surface_coat_source: 'surface_coat_source',
  wardrobe_source: 'wardrobe_source',
  accessory_source: 'accessory_source',
  extension_source: 'extension_source',
  object_source: 'object_source',
  environment_source: 'environment_source',
  style_source: 'style_source',
  preview_source: 'preview_source',
}

/**
 * Safe modular-visual-assets-v2 inherit defaults per binding role.
 * Everything outside `inherit` is automatically forbidden (undeclared = forbid):
 * - identity_source: forbids expression, makeup, wardrobe, background, accessories, hairline/hairstyle...
 * - wardrobe_source: forbids face, hairline, body_identity, expression, background...
 * - style_source: original dimensional visual constraints only; forbids face, body_identity, wardrobe, background.
 */
export const DEFAULT_INHERIT_BY_ROLE: Record<BindingRole, readonly BindingTrait[]> = {
  identity_source: ['face', 'head_geometry', 'scalp_interface'],
  body_source: ['body_identity', 'body_proportion', 'silhouette'],
  surface_coat_source: ['hairline', 'hairstyle', 'silhouette', 'material', 'color_regions'],
  wardrobe_source: ['wardrobe', 'silhouette', 'material', 'color_regions'],
  accessory_source: ['accessories', 'silhouette', 'material', 'color_regions'],
  extension_source: ['silhouette', 'material', 'color_regions'],
  object_source: ['silhouette', 'material', 'color_regions'],
  environment_source: ['background', 'lighting', 'color_regions'],
  style_source: ['style_constraints', 'color_regions', 'lighting'],
  preview_source: ['lighting', 'color_regions'],
}

export function normalizeInheritForbid(inheritInput: readonly string[]): {
  inherit: BindingTrait[]
  forbid: BindingTrait[]
} {
  const inheritSet = new Set<BindingTrait>()
  for (const trait of inheritInput) {
    if ((BINDING_TRAITS as readonly string[]).includes(trait)) {
      inheritSet.add(trait as BindingTrait)
    }
  }
  const inherit = BINDING_TRAITS.filter((t) => inheritSet.has(t))
  const forbid = BINDING_TRAITS.filter((t) => !inheritSet.has(t))
  return { inherit, forbid }
}

export type SlotQALight = 'empty' | 'pass' | 'warn' | 'fail'

export interface SlotQAResult {
  light: SlotQALight
  code: string
  summary: string
}

const CHARACTER_ALPHA_SLOTS = new Set<AssetSlot>([
  'head_core',
  'body_core',
  'surface_coat',
  'wearable',
  'accessory',
  'extension_part',
])

const EDGE_FRINGE_WARN_THRESHOLD = 0.12

/**
 * Deterministic Slot QA traffic light evaluation mirroring modular-visual-assets-v2:
 * - Character slots MUST have true Alpha and NO fake transparency checkerboard.
 * - environment_shell MUST be 100% opaque (no alpha cutouts, no checkerboard).
 * - semantic_object prefers transparent RGBA and rejects fake checkerboard.
 * - preview is always marked non-canonical (canonical=false).
 */
export function evaluateSlotQA(slot: AssetSlot, asset?: AssetDTO | null): SlotQAResult {
  if (!asset) {
    return { light: 'empty', code: 'UNASSIGNED', summary: 'No asset assigned' }
  }

  const blob = asset.blob
  if (!blob || blob.has_alpha === undefined) {
    return {
      light: 'warn',
      code: 'ANALYSIS_PENDING',
      summary: 'Awaiting alpha analysis metrics',
    }
  }

  if (blob.fake_alpha_suspect) {
    return {
      light: 'fail',
      code: 'FAKE_ALPHA_CHECKERBOARD',
      summary: 'Fake checkerboard transparency detected',
    }
  }

  if (CHARACTER_ALPHA_SLOTS.has(slot)) {
    if (!blob.has_alpha) {
      return {
        light: 'fail',
        code: 'ALPHA_REQUIRED',
        summary: 'Character slot requires transparent RGBA PNG',
      }
    }
    if ((blob.edge_fringe_ratio ?? 0) > EDGE_FRINGE_WARN_THRESHOLD) {
      return {
        light: 'warn',
        code: 'HIGH_EDGE_FRINGE',
        summary: `High semi-transparent fringe (${Math.round((blob.edge_fringe_ratio ?? 0) * 100)}%)`,
      }
    }
    return {
      light: 'pass',
      code: 'ALPHA_OK',
      summary: `True RGBA alpha (${Math.round((blob.alpha_coverage ?? 0) * 100)}% coverage)`,
    }
  }

  if (slot === 'environment_shell') {
    const coverage = blob.alpha_coverage ?? (blob.has_alpha ? 0 : 1)
    if (blob.has_alpha && coverage < 0.999) {
      return {
        light: 'fail',
        code: 'OPAQUE_REQUIRED',
        summary: 'environment_shell must be 100% opaque',
      }
    }
    return {
      light: 'pass',
      code: 'OPAQUE_OK',
      summary: '100% opaque canvas verified',
    }
  }

  if (slot === 'semantic_object') {
    if (!blob.has_alpha) {
      return {
        light: 'warn',
        code: 'PREFERS_ALPHA',
        summary: 'Object slot defaults to transparent RGBA',
      }
    }
    return {
      light: 'pass',
      code: 'ALPHA_OK',
      summary: 'Isolated RGBA object verified',
    }
  }

  return {
    light: 'pass',
    code: 'PREVIEW_NON_CANONICAL',
    summary: 'Inspection preview (canonical=false)',
  }
}

export interface SlotAssignmentState {
  assetId: string | null
  bindingRole: BindingRole
  inherit: BindingTrait[]
}

export interface ReferenceBindingEntry {
  slot: AssetSlot
  asset_ref: string
  binding_role: BindingRole
  view_id?: string
  canonical: boolean
  undeclared_policy: 'forbid'
  inherit: BindingTrait[]
  forbid: BindingTrait[]
}

export interface ReferenceBindingsPayload {
  schema: 'weft.reference_bindings.v2'
  undeclared_policy: 'forbid'
  bindings: ReferenceBindingEntry[]
}

export function buildReferenceBindingsPayload(
  assignments: Record<AssetSlot, SlotAssignmentState>,
  assetsById: ReadonlyMap<string, AssetDTO>,
): ReferenceBindingsPayload {
  const bindings: ReferenceBindingEntry[] = []

  for (const spec of CANONICAL_SLOTS) {
    const entry = assignments[spec.id]
    if (!entry?.assetId) continue
    const asset = assetsById.get(entry.assetId)
    const { inherit, forbid } = normalizeInheritForbid(entry.inherit)
    bindings.push({
      slot: spec.id,
      asset_ref: `weft://asset/${entry.assetId}`,
      binding_role: entry.bindingRole,
      ...(asset?.view_id ? { view_id: asset.view_id } : {}),
      canonical: spec.canonical,
      undeclared_policy: 'forbid',
      inherit,
      forbid,
    })
  }

  return {
    schema: 'weft.reference_bindings.v2',
    undeclared_policy: 'forbid',
    bindings,
  }
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KiB', 'MiB', 'GiB']
  let val = bytes
  let idx = 0
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024
    idx += 1
  }
  return `${val >= 10 || idx === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`
}

const SLOT_LABELS_ZH: Record<AssetSlot, string> = {
  head_core: '头模核心',
  body_core: '体态核心',
  surface_coat: '发型表层',
  wearable: '主服装',
  accessory: '核心配饰',
  extension_part: '扩展部件',
  semantic_object: '独立道具',
  environment_shell: '环境基壳',
  preview: '综合预览',
}

const TRAIT_LABELS_ZH: Record<BindingTrait, string> = {
  face: '脸型',
  head_geometry: '头骨比例',
  scalp_interface: '发际线接口',
  hairline: '发际线',
  hairstyle: '发型轮廓',
  expression: '神态表情',
  makeup: '妆容',
  body_identity: '体态身份',
  body_proportion: '身材比例',
  wardrobe: '服装版型',
  accessories: '配饰细节',
  silhouette: '整体轮廓',
  material: '材质肌理',
  color_regions: '色块分布',
  lighting: '光影方向',
  background: '背景环境',
  style_constraints: '风格约束',
}

const VIEW_LABELS_ZH: Record<AssetViewID, string> = {
  detail_front: '正面特写',
  front_left_three_quarter: '左前 3/4',
  left_profile: '左侧 90°',
  back: '背面 180°',
  right_profile: '右侧 90°',
  front_right_three_quarter: '右前 3/4',
}

const BINDING_ROLE_LABELS_ZH: Record<BindingRole, string> = {
  identity_source: '身份锁定源',
  body_source: '体态结构源',
  surface_coat_source: '发型表层源',
  wardrobe_source: '服装材质源',
  accessory_source: '配饰细节源',
  extension_source: '扩展部件源',
  object_source: '道具对象源',
  environment_source: '环境光影源',
  style_source: '视觉风格源',
  preview_source: '预览参考源',
}

export function getSlotLabel(slot: AssetSlot | string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN' && slot in SLOT_LABELS_ZH) {
    return SLOT_LABELS_ZH[slot as AssetSlot]
  }
  const spec = CANONICAL_SLOTS.find((s) => s.id === slot)
  return spec?.label ?? slot
}

export function getTraitLabel(trait: BindingTrait | string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN' && trait in TRAIT_LABELS_ZH) {
    return TRAIT_LABELS_ZH[trait as BindingTrait]
  }
  return trait.replace(/_/g, ' ')
}

export function getViewLabel(viewId: AssetViewID | string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN' && viewId in VIEW_LABELS_ZH) {
    return VIEW_LABELS_ZH[viewId as AssetViewID]
  }
  const spec = CANONICAL_VIEWS.find((v) => v.id === viewId)
  return spec?.label ?? viewId
}

export function getBindingRoleLabel(role: BindingRole | string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN' && role in BINDING_ROLE_LABELS_ZH) {
    return BINDING_ROLE_LABELS_ZH[role as BindingRole]
  }
  return role
}

export function getQaLabel(qa: string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN') {
    if (qa === 'approved') return '已通过'
    if (qa === 'rejected') return '已拒绝'
    return '待审核'
  }
  if (qa === 'approved') return 'Approved'
  if (qa === 'rejected') return 'Rejected'
  return 'Pending'
}

export function getRightsLabel(rights: string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN') {
    if (rights === 'user-private') return '个人私密'
    if (rights === 'internal') return '内部使用'
    if (rights === 'public-eval') return '公开评测'
    if (rights === 'licensed') return '已获授权'
  }
  return rights
}

export function getSensitivityLabel(sens: string, locale: 'zh-CN' | 'en'): string {
  if (locale === 'zh-CN') {
    if (sens === 'restricted') return '严格受限'
    if (sens === 'personal') return '个人肖像'
    return '常规'
  }
  return sens
}

export function getSlotQASummary(qa: SlotQAResult, locale: 'zh-CN' | 'en'): string {
  if (locale !== 'zh-CN') return qa.summary
  switch (qa.code) {
    case 'UNASSIGNED':
      return '尚未绑定视觉素材'
    case 'ANALYSIS_PENDING':
      return '等待透明通道分析'
    case 'FAKE_ALPHA_CHECKERBOARD':
      return '检测到疑似假透明棋盘格'
    case 'ALPHA_REQUIRED':
      return '角色槽位需要真实 RGBA 透明底 PNG'
    case 'HIGH_EDGE_FRINGE':
      return '边缘半透明杂边偏高'
    case 'ALPHA_OK':
      return '真实 RGBA 透明通道已通过'
    case 'OPAQUE_REQUIRED':
      return '环境基壳需为 100% 不透明画面'
    case 'OPAQUE_OK':
      return '100% 不透明环境画面已通过'
    case 'PREFERS_ALPHA':
      return '独立道具建议使用 RGBA 透明底'
    case 'PREVIEW_NON_CANONICAL':
      return '综合预览参考（非规范隔离槽位）'
    default:
      return qa.summary
  }
}
