import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Shared bilingual copy for Wave 1B — Image Region Pin & Tagging, Pixel Loupe eyedropper,
 * and Companion Pairing UI. `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Lightbox tools & shortcuts
  'tools.regionToggle': 'Mark a part (R)',
  'tools.regionActive': 'Click a point, or drag a box around a part',
  'tools.loupeToggle': 'Pick a colour (I)',
  'tools.loupeActive': 'Click copies the colour, ⇧ click copies it as OKLCH',
  'tools.exit': 'Done',

  // Region overlay & editor popover
  'region.overlayAria': 'Marks on the picture',
  'region.defaultLabel': 'Part {index}',
  'region.defaultPinLabel': 'Point {index}',
  'region.editorTitleNew': 'New mark',
  'region.editorTitleEdit': 'Edit mark',
  'region.label': 'Name',
  'region.labelPlaceholder': 'Such as main button, top bar, accent colour',
  'region.tags': 'Tags',
  'region.tagsPlaceholder': 'Tags, with commas between them',
  'region.note': 'Note',
  'region.notePlaceholder': 'What stands out in this detail?',
  'region.color': 'Colour',
  'region.colorNone': 'No colour',
  'region.save': 'Save',
  'region.cancel': 'Cancel',
  'region.delete': 'Delete mark',
  'region.deleted': 'Mark deleted',
  'region.saveFailed': 'The mark could not be saved',
  'region.deleteFailed': 'The mark could not be deleted',

  // Inspector regions section
  'regions.heading': 'Marks',
  'regions.count': '{count}',
  'regions.empty': 'Nothing marked yet.',
  'regions.addInLightbox': 'Mark a part',
  'regions.focusAria': 'Go to {label}',
  'regions.copyRef': 'Copy reference',
  'regions.copiedRef': 'Copied {ref}',
  'regions.mentionAgent': 'Ask the Agent',
  'regions.mentionPrompt': 'Analyze the detail {mention} in this image:',
  'regions.mentionSent': 'Handed to the Agent',
  'regions.loadError': 'The marks could not be loaded.',
  'regions.retry': 'Retry',

  // Pixel loupe eyedropper
  'loupe.aria': 'Lens',
  'loupe.copyHex': 'Copy HEX',
  'loupe.copyOklch': 'Copy OKLCH',
  'loupe.copyRgb': 'Copy RGB',
  'loupe.findSimilar': 'Similar colours',
  'loupe.saveSwatch': 'Mark this colour',
  'loupe.swatchSaved': 'Marked {hex}',
  'loupe.taintedTitle': 'No colour to pick here',
  'loupe.taintedBody': 'This picture comes from another site, and the browser does not let anyone read it.',
  'loupe.close': 'Close',

  // Companion pairing modal
  'pair.title': 'Something wants to connect',
  'pair.subtitle': 'Approve it only if it shows the same code.',
  'pair.codeLabel': 'Code',
  'pair.clientLabel': 'Name',
  'pair.kindLabel': 'Kind',
  'pair.originLabel': 'Comes from',
  'pair.originLoopback': 'This computer',
  'pair.scopesLabel': 'Wants to',
  'pair.expiresIn': 'Expires in {time}',
  'pair.expired': 'The code has expired. Start again over there.',
  'pair.readOnlyNotice': 'Weft is read-only right now. Unlock it to approve.',
  'pair.approve': 'Approve',
  'pair.deny': 'Deny',
  'pair.approving': 'Approving…',
  'pair.denying': 'Denying…',
  'pair.approvedToast': 'Paired {name}',
  'pair.deniedToast': 'Denied pairing for {name}',
  'pair.failed': 'That did not work. Try again.',
  'pair.queueCount': '+{count} waiting',

  // Companion client kinds & scopes (human-readable, no raw enums)
  'companion.kind.clipper': 'Browser clipper',
  'companion.kind.raycast': 'Raycast extension',
  'companion.kind.shortcuts': 'macOS Shortcuts',
  'companion.kind.custom': 'Small tool',
  'companion.scope.read': 'read the library',
  'companion.scope.capture': 'add to it',
  'companion.scope.tag': 'edit tags and marks',
  'companion.scope.full': 'do everything',

  // Companion clients panel
  'clients.title': 'Extensions and small tools',
  'clients.subtitle': 'What may get into your library. Their keys stay on this computer.',
  'clients.empty': 'None yet. Press “connect” in the Weft browser extension or in Raycast.',
  'clients.active': 'Active',
  'clients.revoked': 'Shut out',
  'clients.lastUsed': 'last here {time}',
  'clients.neverUsed': 'never used',
  'clients.pairedAt': 'Paired {date}',
  'clients.revoke': 'Shut out',
  'clients.revoking': 'Shutting out…',
  'clients.revokedToast': '{name} can no longer get in',
  'clients.loadError': 'The list could not be loaded.',
  'clients.retry': 'Retry',

  // Wave 4B: Hover-Scrub & Animated Tiles
  'mediaTile.videoScrubAria': 'Scrubbing at {time}',
  'mediaTile.audioScrubAria': 'Preview position {time}',
  'mediaTile.svgBadge': 'SVG',
  'mediaTile.svgPlay': 'Play SVG animation',
  'mediaTile.svgPause': 'Pause SVG animation',
  'mediaTile.lottieBadge': 'Lottie',
  'mediaTile.lottieIdleHint': 'Hover to play',
  'mediaTile.lottieReducedHint': 'Press play to preview',
  'mediaTile.lottiePlay': 'Play Lottie animation',
  'mediaTile.lottiePause': 'Pause Lottie animation',
  'mediaTile.lottieLoading': 'Loading animation…',
  'mediaTile.lottieError': 'Animation preview unavailable',
} as const

export type RegionCompanionKey = keyof typeof en

const zhCN: Record<RegionCompanionKey, string> = {
  // 灯箱工具与快捷键
  'tools.regionToggle': '标出局部（R）',
  'tools.regionActive': '点一下标一个点，拖一下框一块',
  'tools.loupeToggle': '取色（I）',
  'tools.loupeActive': '点一下拷贝色值，按住 ⇧ 点拷贝 OKLCH',
  'tools.exit': '完成',

  // 区域标注浮层与编辑气泡
  'region.overlayAria': '图上的标注',
  'region.defaultLabel': '局部 {index}',
  'region.defaultPinLabel': '标点 {index}',
  'region.editorTitleNew': '新标注',
  'region.editorTitleEdit': '修改标注',
  'region.label': '名称',
  'region.labelPlaceholder': '例如：主按钮、顶栏、主色块',
  'region.tags': '标签',
  'region.tagsPlaceholder': '标签，用逗号隔开',
  'region.note': '批注',
  'region.notePlaceholder': '这一处好在哪里？',
  'region.color': '颜色',
  'region.colorNone': '不带颜色',
  'region.save': '保存',
  'region.cancel': '取消',
  'region.delete': '删除标注',
  'region.deleted': '标注已删除',
  'region.saveFailed': '标注没有保存成功',
  'region.deleteFailed': '标注没有删除成功',

  // 检视栏局部标注列表
  'regions.heading': '标注',
  'regions.count': '{count}',
  'regions.empty': '还没有标注。',
  'regions.addInLightbox': '标出一处',
  'regions.focusAria': '定位到{label}',
  'regions.copyRef': '拷贝引用',
  'regions.copiedRef': '已拷贝 {ref}',
  'regions.mentionAgent': '问 Agent',
  'regions.mentionPrompt': '请分析这张图中的局部 {mention}：',
  'regions.mentionSent': '已交给 Agent',
  'regions.loadError': '标注没有读出来。',
  'regions.retry': '重试',

  // 像素取色放大镜
  'loupe.aria': '放大镜',
  'loupe.copyHex': '拷贝 HEX',
  'loupe.copyOklch': '拷贝 OKLCH',
  'loupe.copyRgb': '拷贝 RGB',
  'loupe.findSimilar': '找相近的颜色',
  'loupe.saveSwatch': '标在图上',
  'loupe.swatchSaved': '已标上 {hex}',
  'loupe.taintedTitle': '这张图取不了色',
  'loupe.taintedBody': '图片来自别的网站，浏览器不允许读取它的颜色。',
  'loupe.close': '关闭',

  // 伴随工具配对审批弹窗
  'pair.title': '有工具想连接 Weft',
  'pair.subtitle': '两边显示的码一样，再点同意。',
  'pair.codeLabel': '验证码',
  'pair.clientLabel': '名字',
  'pair.kindLabel': '种类',
  'pair.originLabel': '来自',
  'pair.originLoopback': '这台电脑',
  'pair.scopesLabel': '想要',
  'pair.expiresIn': '{time} 后失效',
  'pair.expired': '码已经失效，请在那边重新发起。',
  'pair.readOnlyNotice': '现在是只读，解锁后才能同意。',
  'pair.approve': '同意',
  'pair.deny': '拒绝',
  'pair.approving': '正在连接…',
  'pair.denying': '正在拒绝…',
  'pair.approvedToast': '{name} 已连接',
  'pair.deniedToast': '已拒绝 {name}',
  'pair.failed': '没有成功，请再试一次。',
  'pair.queueCount': '后面还有 {count} 个',

  // 客户端类型与权限人性化文案
  'companion.kind.clipper': '浏览器扩展',
  'companion.kind.raycast': 'Raycast 扩展',
  'companion.kind.shortcuts': 'macOS 快捷指令',
  'companion.kind.custom': '小工具',
  'companion.scope.read': '读素材库',
  'companion.scope.capture': '往里存东西',
  'companion.scope.tag': '改标签和标注',
  'companion.scope.full': '什么都能做',

  // 已配对伴随工具面板
  'clients.title': '扩展和小工具',
  'clients.subtitle': '可以访问你素材库的东西。它们的钥匙只存在这台电脑上。',
  'clients.empty': '还没有。在 Weft 浏览器扩展或 Raycast 里点「连接」就会出现。',
  'clients.active': '已启用',
  'clients.revoked': '已停用',
  'clients.lastUsed': '上次 {time}',
  'clients.neverUsed': '还没用过',
  'clients.pairedAt': '配对于 {date}',
  'clients.revoke': '停用',
  'clients.revoking': '正在停用…',
  'clients.revokedToast': '{name} 不能再访问了',
  'clients.loadError': '列表没有加载出来。',
  'clients.retry': '重试',

  // Wave 4B: 网格动媒擦洗与安全动图
  'mediaTile.videoScrubAria': '预览进度 {time}',
  'mediaTile.audioScrubAria': '试听定位 {time}',
  'mediaTile.svgBadge': 'SVG',
  'mediaTile.svgPlay': '播放 SVG 动效',
  'mediaTile.svgPause': '暂停 SVG 动效',
  'mediaTile.lottieBadge': 'Lottie',
  'mediaTile.lottieIdleHint': '悬停播放',
  'mediaTile.lottieReducedHint': '点击播放预览',
  'mediaTile.lottiePlay': '播放 Lottie 动效',
  'mediaTile.lottiePause': '暂停 Lottie 动效',
  'mediaTile.lottieLoading': '正在加载动效…',
  'mediaTile.lottieError': '动效预览暂不可用',
}

export const regionCompanionCopy = { 'zh-CN': zhCN, en } as const

export type RegionCompanionParams = Record<string, string | number>

export function translateRegionCompanion(
  locale: StudioLocale,
  key: RegionCompanionKey,
  params?: RegionCompanionParams,
): string {
  const raw: string = regionCompanionCopy[locale]?.[key] ?? en[key]
  if (!params) return raw
  return raw.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    params[name] === undefined ? placeholder : String(params[name]),
  )
}

export function useRegionCompanionT() {
  const locale = useI18nStore((state) => state.locale)
  return useMemo(
    () => (key: RegionCompanionKey, params?: RegionCompanionParams) =>
      translateRegionCompanion(locale, key, params),
    [locale],
  )
}
