import type {
  CompileExportTarget,
  DramaGenre,
  DramaItemStatus,
  DramaStage,
} from '../../api/types.gen'
import type { AccentPalette, CreativeIconName } from '../../components/icons/CreativeIcon'
import type { StudioLocale } from '../../i18n'

export interface DramaStageSpec {
  id: DramaStage
  step: number
  icon: CreativeIconName
  accent: AccentPalette
  titleZh: string
  titleEn: string
  shortZh: string
  shortEn: string
  descZh: string
  descEn: string
  recommendedIds: readonly string[]
  keywords: readonly string[]
}

export const DRAMA_STAGES: readonly DramaStageSpec[] = [
  {
    id: 'story',
    step: 1,
    icon: 'scroll-text',
    accent: 'amber',
    titleZh: '立项与剧本',
    titleEn: 'Story & Script',
    shortZh: '剧本',
    shortEn: 'Story',
    descZh: '世界观圣经、单集梗概、冲突节拍与分场脚本',
    descEn: 'Story bible, episode synopsis, conflict beats & scene scripts',
    recommendedIds: [
      'ai-drama-project-brief',
      'ai-drama-story-bible',
      'ai-drama-episode-script',
      'ai-drama-scene-breakdown',
    ],
    keywords: ['story', 'script', 'bible', 'brief', 'episode', 'outline', 'writing', 'drama'],
  },
  {
    id: 'character',
    step: 2,
    icon: 'user-round',
    accent: 'violet',
    titleZh: '角色与定妆锁',
    titleEn: 'Character & Visual Lock',
    shortZh: '角色',
    shortEn: 'Character',
    descZh: '角色人设卡、六视角定妆头模与 9 槽位主体资产锁',
    descEn: 'Character sheets, 6-view turnarounds & 9-slot subject visual lock',
    recommendedIds: [
      'ai-drama-character-assets',
      'ai-drama-character-sheet',
      'ai-drama-wardrobe-lookdev',
      'modular-visual-assets',
    ],
    keywords: ['character', 'portrait', 'head', 'wardrobe', 'avatar', 'subject', 'kit', 'costume'],
  },
  {
    id: 'scene',
    step: 3,
    icon: 'mountain',
    accent: 'teal',
    titleZh: '场景与光影',
    titleEn: 'Scene & Lighting',
    shortZh: '场景',
    shortEn: 'Scene',
    descZh: '主场景环境空镜、色域基调、材质质感与布光方案',
    descEn: 'Key environments, atmosphere plates, lighting rigs & color scripts',
    recommendedIds: [
      'ai-drama-scene-environment',
      'ai-drama-lighting-colorscript',
      'ai-drama-prop-design',
    ],
    keywords: ['scene', 'environment', 'location', 'lighting', 'prop', 'architecture', 'set'],
  },
  {
    id: 'shot',
    step: 4,
    icon: 'clapperboard',
    accent: 'sky',
    titleZh: '分镜与视频',
    titleEn: 'Storyboard & Motion',
    shortZh: '分镜',
    shortEn: 'Shot',
    descZh: '关键帧分镜提示词、运镜调度与图生视频动效描述',
    descEn: 'Keyframe storyboard prompts, camera blocking & I2V motion control',
    recommendedIds: [
      'ai-drama-storyboard-frames',
      'ai-drama-keyframe-compose',
      'ai-drama-i2v-motion',
      'ai-drama-camera-blocking',
    ],
    keywords: ['shot', 'storyboard', 'video', 'motion', 'camera', 'keyframe', 'i2v', 'kling'],
  },
  {
    id: 'audio',
    step: 5,
    icon: 'headphones',
    accent: 'rose',
    titleZh: '音频与配音',
    titleEn: 'Audio & Voice',
    shortZh: '音频',
    shortEn: 'Audio',
    descZh: '角色音色对白情绪脚本、环境氛围音与情绪配乐',
    descEn: 'Voice casting, dialogue emotion direction, foley & original score',
    recommendedIds: [
      'ai-drama-voice-dialogue',
      'ai-drama-sound-design',
      'ai-drama-score-brief',
    ],
    keywords: ['audio', 'voice', 'dialogue', 'music', 'sound', 'sfx', 'narration'],
  },
] as const

export interface DramaBlueprintSpec {
  genre: DramaGenre
  icon: CreativeIconName
  accent: AccentPalette
  recipeId: string
  titleZh: string
  titleEn: string
  descZh: string
  descEn: string
}

export const DRAMA_BLUEPRINTS: readonly DramaBlueprintSpec[] = [
  {
    genre: 'cinematic',
    icon: 'clapperboard',
    accent: 'amber',
    recipeId: 'drama-scene-package-cinematic-v1',
    titleZh: '电影感 AI 剧情片',
    titleEn: 'Cinematic AI Film',
    descZh: '宽屏电影级布光、角色视觉锁与镜头叙事全链路',
    descEn: 'Widescreen theatrical lighting, subject visual lock & director shots',
  },
  {
    genre: 'vertical_short',
    icon: 'zap',
    accent: 'rose',
    recipeId: 'drama-vertical-short-v1',
    titleZh: '竖屏爆款短剧 (9:16)',
    titleEn: 'Vertical Short Drama (9:16)',
    descZh: '强钩子节奏、紧凑分镜与高频情绪反转短剧模板',
    descEn: 'Fast-hook 9:16 rhythm, punchy pacing & episodic cliffhangers',
  },
  {
    genre: 'manga_drama',
    icon: 'sparkles',
    accent: 'violet',
    recipeId: 'drama-manga-anime-v1',
    titleZh: '二次元动态漫剧',
    titleEn: 'Anime & Manga Drama',
    descZh: '赛璐璐画风锁定、多角度三视图与夸张动效分镜',
    descEn: 'Cel-shaded style lock, turnaround sheets & expressive anime beats',
  },
  {
    genre: 'brand_micro',
    icon: 'aperture',
    accent: 'sky',
    recipeId: 'drama-brand-commercial-v1',
    titleZh: '品牌创意微电影',
    titleEn: 'Brand Micro-Film',
    descZh: '产品英雄镜头、高质感色调统一与广告节奏脚本',
    descEn: 'Hero product cinematography, cohesive color palette & commercial arc',
  },
  {
    genre: 'audio_drama',
    icon: 'headphones',
    accent: 'teal',
    recipeId: 'drama-audio-visual-v1',
    titleZh: '有声漫 / 广播剧视觉化',
    titleEn: 'Audio Drama & Visual Novel',
    descZh: '多角色声线导演、情感旁白与氛围立绘关键帧',
    descEn: 'Multi-voice direction, emotional narration & atmospheric key art',
  },
] as const

export interface ExportTargetSpec {
  id: CompileExportTarget
  icon: CreativeIconName
  accent: AccentPalette
  labelZh: string
  labelEn: string
  formatHint: string
  descZh: string
  descEn: string
}

export const EXPORT_TARGETS: readonly ExportTargetSpec[] = [
  {
    id: 'eikona_scaena',
    icon: 'cpu',
    accent: 'amber',
    labelZh: 'Eikona / Scaena',
    labelEn: 'Eikona / Scaena',
    formatHint: 'JSON',
    descZh: '结构化多阶段交付包，包含槽位引用与变量载荷',
    descEn: 'Structured multi-stage payload with reference bindings & vars',
  },
  {
    id: 'midjourney',
    icon: 'camera',
    accent: 'sky',
    labelZh: 'Midjourney',
    labelEn: 'Midjourney',
    formatHint: 'TXT',
    descZh: '附带 --ar / --cref / --sref 参数建议的精炼英文提示词',
    descEn: 'Curated English prompts with --ar / --cref / --sref hints',
  },
  {
    id: 'flux',
    icon: 'wand-2',
    accent: 'violet',
    labelZh: 'Flux',
    labelEn: 'Flux',
    formatHint: 'TXT',
    descZh: '自然语言长句摄影描述，适配 Flux.1 / Kontex 风格',
    descEn: 'Natural-language photographic prose optimized for Flux',
  },
  {
    id: 'kling_seedance',
    icon: 'video',
    accent: 'rose',
    labelZh: '可灵 / 即梦',
    labelEn: 'Kling / Seedance',
    formatHint: 'TXT',
    descZh: '主体动作 + 运镜轨迹 + 镜头时长节奏视频提示词',
    descEn: 'Subject motion, camera movement & duration cues for I2V',
  },
  {
    id: 'comfyui',
    icon: 'layers',
    accent: 'emerald',
    labelZh: 'ComfyUI',
    labelEn: 'ComfyUI',
    formatHint: 'JSON',
    descZh: '节点批量注入参数表与正向/负向提示词映射',
    descEn: 'Batch workflow node inputs and positive/negative prompt map',
  },
  {
    id: 'storyboard_csv',
    icon: 'layout-grid',
    accent: 'teal',
    labelZh: '分镜表 CSV',
    labelEn: 'Storyboard CSV',
    formatHint: 'CSV',
    descZh: '可直接导入飞书多维表格 / Excel 的标准制片分镜表',
    descEn: 'Production spreadsheet ready for Excel, Sheets, or Lark Base',
  },
  {
    id: 'production_markdown',
    icon: 'book-open',
    accent: 'ivory',
    labelZh: '制片手册 MD',
    labelEn: 'Production Bible MD',
    formatHint: 'MD',
    descZh: '包含剧本、角色锁、场景与全分镜的导演制片圣经',
    descEn: 'Complete director production bible across all 5 stages',
  },
] as const

export function getGenreLabel(genre: string | undefined, locale: StudioLocale): string {
  const found = DRAMA_BLUEPRINTS.find((b) => b.genre === genre)
  if (!found) return genre || (locale === 'zh-CN' ? '电影感剧情' : 'Cinematic')
  return locale === 'zh-CN' ? found.titleZh : found.titleEn
}

export function getStageSpec(stage: string): DramaStageSpec {
  return DRAMA_STAGES.find((s) => s.id === stage) ?? DRAMA_STAGES[0]
}

export function getStageLabel(stage: string, locale: StudioLocale, short = false): string {
  const spec = getStageSpec(stage)
  if (short) return locale === 'zh-CN' ? spec.shortZh : spec.shortEn
  return locale === 'zh-CN' ? spec.titleZh : spec.titleEn
}

export function getItemStatusLabel(status: DramaItemStatus | string, locale: StudioLocale): string {
  switch (status) {
    case 'approved':
      return locale === 'zh-CN' ? '已定稿' : 'Approved'
    case 'ready':
      return locale === 'zh-CN' ? '已就绪' : 'Ready'
    default:
      return locale === 'zh-CN' ? '草稿' : 'Draft'
  }
}

export function nextItemStatus(status: DramaItemStatus | string): DramaItemStatus {
  if (status === 'draft') return 'ready'
  if (status === 'ready') return 'approved'
  return 'draft'
}

export function parseSolutionRef(
  ref?: string,
): { repo: string; pkg: string; id: string; version?: string } | null {
  if (!ref) return null
  const clean = ref.split('?')[0].trim()
  const match = clean.match(/^promptrepo:\/\/([^/]+)\/([^/]+)\/([^@]+)(?:@(.+))?$/)
  if (!match) return null
  return {
    repo: match[1],
    pkg: match[2],
    id: match[3],
    version: match[4],
  }
}
