import {
  Aperture,
  BookOpen,
  Box,
  Camera,
  CheckCircle2,
  Clapperboard,
  Compass,
  Cpu,
  Crown,
  Eye,
  Feather,
  Film,
  Flame,
  GitFork,
  Globe,
  Headphones,
  Image,
  Languages,
  Layers,
  LayoutGrid,
  Mic,
  Moon,
  Mountain,
  Music,
  Package,
  Palette,
  ScrollText,
  Shield,
  Shirt,
  Sparkles,
  Star,
  Sun,
  UserRound,
  Users,
  Video,
  Wand2,
  Zap,
  type LucideIcon,
} from 'lucide-react'

export type CreativeIconName =
  | 'clapperboard'
  | 'film'
  | 'sparkles'
  | 'camera'
  | 'aperture'
  | 'user-round'
  | 'users'
  | 'shirt'
  | 'mountain'
  | 'sun'
  | 'moon'
  | 'flame'
  | 'palette'
  | 'mic'
  | 'music'
  | 'headphones'
  | 'box'
  | 'wand-2'
  | 'crown'
  | 'globe'
  | 'layers'
  | 'book-open'
  | 'scroll-text'
  | 'eye'
  | 'compass'
  | 'cpu'
  | 'video'
  | 'image'
  | 'feather'
  | 'shield'
  | 'star'
  | 'zap'
  | 'layout-grid'
  | 'package'
  | 'git-fork'
  | 'check-circle-2'
  | 'languages'

export type AccentPalette =
  | 'amber'
  | 'emerald'
  | 'sky'
  | 'violet'
  | 'rose'
  | 'teal'
  | 'indigo'
  | 'ivory'

export interface CreativeIconEntry {
  name: CreativeIconName
  component: LucideIcon
  labelZh: string
  labelEn: string
}

export const CREATIVE_ICON_ENTRIES: readonly CreativeIconEntry[] = [
  { name: 'clapperboard', component: Clapperboard, labelZh: '场记板', labelEn: 'Clapperboard' },
  { name: 'film', component: Film, labelZh: '胶片', labelEn: 'Film' },
  { name: 'sparkles', component: Sparkles, labelZh: '灵感星光', labelEn: 'Sparkles' },
  { name: 'camera', component: Camera, labelZh: '摄影机', labelEn: 'Camera' },
  { name: 'aperture', component: Aperture, labelZh: '光圈镜头', labelEn: 'Aperture' },
  { name: 'user-round', component: UserRound, labelZh: '单人角色', labelEn: 'Character' },
  { name: 'users', component: Users, labelZh: '群像卡司', labelEn: 'Cast' },
  { name: 'shirt', component: Shirt, labelZh: '服化造型', labelEn: 'Wardrobe' },
  { name: 'mountain', component: Mountain, labelZh: '场景外景', labelEn: 'Location' },
  { name: 'sun', component: Sun, labelZh: '日景光照', labelEn: 'Daylight' },
  { name: 'moon', component: Moon, labelZh: '夜景氛围', labelEn: 'Nocturne' },
  { name: 'flame', component: Flame, labelZh: '高燃冲突', labelEn: 'Tension' },
  { name: 'palette', component: Palette, labelZh: '视觉调色', labelEn: 'Palette' },
  { name: 'mic', component: Mic, labelZh: '配音对白', labelEn: 'Voice' },
  { name: 'music', component: Music, labelZh: '原声配乐', labelEn: 'Score' },
  { name: 'headphones', component: Headphones, labelZh: '音效监听', labelEn: 'Sound Mix' },
  { name: 'box', component: Box, labelZh: '3D 道具', labelEn: '3D Prop' },
  { name: 'wand-2', component: Wand2, labelZh: 'AI 生成', labelEn: 'AI Magic' },
  { name: 'crown', component: Crown, labelZh: '商用 Pro', labelEn: 'Pro Crown' },
  { name: 'globe', component: Globe, labelZh: '世界观', labelEn: 'World' },
  { name: 'layers', component: Layers, labelZh: '图层组件', labelEn: 'Layers' },
  { name: 'book-open', component: BookOpen, labelZh: '故事圣经', labelEn: 'Story Bible' },
  { name: 'scroll-text', component: ScrollText, labelZh: '分场剧本', labelEn: 'Script' },
  { name: 'eye', component: Eye, labelZh: '镜头视点', labelEn: 'Lens View' },
  { name: 'compass', component: Compass, labelZh: '探索市场', labelEn: 'Explore' },
  { name: 'cpu', component: Cpu, labelZh: '引擎管线', labelEn: 'Engine' },
  { name: 'video', component: Video, labelZh: '动态视频', labelEn: 'Motion' },
  { name: 'image', component: Image, labelZh: '关键帧', labelEn: 'Keyframe' },
  { name: 'feather', component: Feather, labelZh: '文稿台词', labelEn: 'Dialogue' },
  { name: 'shield', component: Shield, labelZh: '资产锁定', labelEn: 'Visual Lock' },
  { name: 'star', component: Star, labelZh: '精选收藏', labelEn: 'Featured' },
  { name: 'zap', component: Zap, labelZh: '高能节拍', labelEn: 'Beat' },
  { name: 'layout-grid', component: LayoutGrid, labelZh: '分镜画板', labelEn: 'Storyboard' },
  { name: 'package', component: Package, labelZh: '套件包', labelEn: 'Pack' },
  { name: 'git-fork', component: GitFork, labelZh: '分支派生', labelEn: 'Fork' },
  { name: 'check-circle-2', component: CheckCircle2, labelZh: '质检定稿', labelEn: 'Approved' },
] as const

export const CREATIVE_ICON_MAP: ReadonlyMap<string, CreativeIconEntry> = new Map(
  CREATIVE_ICON_ENTRIES.map((entry) => [entry.name, entry]),
)

export interface AccentPaletteEntry {
  id: AccentPalette
  labelZh: string
  labelEn: string
  fgVar: string
  bgVar: string
  swatchHex: string
}

export const ACCENT_PALETTES: readonly AccentPaletteEntry[] = [
  { id: 'amber', labelZh: '琥珀暖金', labelEn: 'Amber', fgVar: 'var(--pal-amber)', bgVar: 'var(--pal-amber-bg)', swatchHex: '#e2b166' },
  { id: 'emerald', labelZh: '暗房翠绿', labelEn: 'Emerald', fgVar: 'var(--pal-emerald)', bgVar: 'var(--pal-emerald-bg)', swatchHex: '#34d399' },
  { id: 'sky', labelZh: '天青胶片', labelEn: 'Sky', fgVar: 'var(--pal-sky)', bgVar: 'var(--pal-sky-bg)', swatchHex: '#60a5fa' },
  { id: 'violet', labelZh: '迷雾紫罗兰', labelEn: 'Violet', fgVar: 'var(--pal-violet)', bgVar: 'var(--pal-violet-bg)', swatchHex: '#a78bfa' },
  { id: 'rose', labelZh: '绯红焦段', labelEn: 'Rose', fgVar: 'var(--pal-rose)', bgVar: 'var(--pal-rose-bg)', swatchHex: '#fb7185' },
  { id: 'teal', labelZh: '青碧影调', labelEn: 'Teal', fgVar: 'var(--pal-teal)', bgVar: 'var(--pal-teal-bg)', swatchHex: '#2dd4bf' },
  { id: 'indigo', labelZh: '靛蓝深空', labelEn: 'Indigo', fgVar: 'var(--pal-indigo)', bgVar: 'var(--pal-indigo-bg)', swatchHex: '#818cf8' },
  { id: 'ivory', labelZh: '象牙中性', labelEn: 'Ivory', fgVar: 'var(--pal-ivory)', bgVar: 'var(--pal-ivory-bg)', swatchHex: '#f2efe9' },
] as const

export const ACCENT_PALETTE_MAP: ReadonlyMap<string, AccentPaletteEntry> = new Map(
  ACCENT_PALETTES.map((p) => [p.id, p]),
)

export function resolveCreativeIcon(name?: string): LucideIcon {
  if (!name) return Sparkles
  const normalized = name.trim().toLowerCase().replace(/_/g, '-')
  if (normalized === 'wand') return Wand2
  if (normalized === 'languages') return Languages
  return CREATIVE_ICON_MAP.get(normalized)?.component ?? Sparkles
}

export function resolveAccentPalette(accent?: string): AccentPaletteEntry {
  if (!accent) return ACCENT_PALETTES[0]
  const normalized = accent.trim().toLowerCase()
  return ACCENT_PALETTE_MAP.get(normalized) ?? ACCENT_PALETTES[0]
}

export function getCategoryIconSpec(category?: string): {
  icon: CreativeIconName
  accent: AccentPalette
} {
  switch ((category ?? '').toLowerCase()) {
    case 'video':
      return { icon: 'clapperboard', accent: 'amber' }
    case 'image':
      return { icon: 'camera', accent: 'sky' }
    case 'writing':
      return { icon: 'scroll-text', accent: 'violet' }
    case 'audio':
      return { icon: 'headphones', accent: 'teal' }
    case '3d':
      return { icon: 'box', accent: 'indigo' }
    case 'design':
      return { icon: 'palette', accent: 'rose' }
    case 'engineering':
      return { icon: 'cpu', accent: 'emerald' }
    case 'agent':
      return { icon: 'wand-2', accent: 'violet' }
    case 'marketing':
      return { icon: 'flame', accent: 'amber' }
    case 'product':
      return { icon: 'layers', accent: 'sky' }
    case 'research':
      return { icon: 'book-open', accent: 'teal' }
    default:
      return { icon: 'sparkles', accent: 'ivory' }
  }
}

export function getDramaStageIconSpec(stage?: string): {
  icon: CreativeIconName
  accent: AccentPalette
} {
  switch ((stage ?? '').toLowerCase()) {
    case 'story':
      return { icon: 'scroll-text', accent: 'amber' }
    case 'character':
      return { icon: 'user-round', accent: 'violet' }
    case 'scene':
      return { icon: 'mountain', accent: 'teal' }
    case 'shot':
      return { icon: 'clapperboard', accent: 'sky' }
    case 'audio':
      return { icon: 'headphones', accent: 'rose' }
    default:
      return { icon: 'film', accent: 'ivory' }
  }
}
