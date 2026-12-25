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
  'pair.title': 'Companion pairing request',
  'pair.subtitle': 'Confirm the 6-digit code matches the requesting app before approving access.',
  'pair.codeLabel': 'Verification code',
  'pair.clientLabel': 'Application',
  'pair.kindLabel': 'Client type',
  'pair.originLabel': 'Bound origin',
  'pair.originLoopback': 'Local loopback only',
  'pair.scopesLabel': 'Requested permissions',
  'pair.expiresIn': 'Expires in {time}',
  'pair.expired': 'Code expired. Start pairing again from the companion app.',
  'pair.readOnlyNotice': 'Workspace is currently read-only. Unlock to approve pairing.',
  'pair.approve': 'Approve',
  'pair.deny': 'Deny',
  'pair.approving': 'Approving…',
  'pair.denying': 'Denying…',
  'pair.approvedToast': 'Paired {name}',
  'pair.deniedToast': 'Denied pairing for {name}',
  'pair.failed': 'Could not complete pairing request.',
  'pair.queueCount': '+{count} waiting',

  // Companion client kinds & scopes (human-readable, no raw enums)
  'companion.kind.clipper': 'Browser clipper',
  'companion.kind.raycast': 'Raycast extension',
  'companion.kind.shortcuts': 'macOS Shortcuts',
  'companion.kind.custom': 'Companion app',
  'companion.scope.read': 'Read library',
  'companion.scope.capture': 'Capture assets',
  'companion.scope.tag': 'Edit tags & regions',
  'companion.scope.full': 'Full workspace access',

  // Companion clients panel
  'clients.title': 'Paired companion apps',
  'clients.subtitle': 'Browser extensions and local utilities authenticate with origin-bound hashed tokens that never leave this device.',
  'clients.empty': 'No companion apps paired yet. Use one-click pairing in Weft Clipper or Raycast to connect.',
  'clients.active': 'Active',
  'clients.revoked': 'Revoked',
  'clients.lastUsed': 'Last active {time}',
  'clients.neverUsed': 'Never used',
  'clients.pairedAt': 'Paired {date}',
  'clients.revoke': 'Revoke access',
  'clients.revoking': 'Revoking…',
  'clients.revokedToast': 'Revoked access for {name}',
  'clients.loadError': 'Paired companion apps are unavailable.',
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
  'pair.title': '伴随工具配对请求',
  'pair.subtitle': '请核对下方 6 位验证码与请求端一致后再批准访问。',
  'pair.codeLabel': '配对验证码',
  'pair.clientLabel': '应用名称',
  'pair.kindLabel': '客户端类型',
  'pair.originLabel': '绑定来源',
  'pair.originLoopback': '仅限本机回环',
  'pair.scopesLabel': '申请权限',
  'pair.expiresIn': '剩余 {time} 有效',
  'pair.expired': '验证码已过期，请在伴随工具中重新发起配对。',
  'pair.readOnlyNotice': '当前处于只读模式，解锁工作区后方可批准配对。',
  'pair.approve': '批准连接',
  'pair.deny': '拒绝',
  'pair.approving': '正在批准…',
  'pair.denying': '正在拒绝…',
  'pair.approvedToast': '已批准 {name} 配对',
  'pair.deniedToast': '已拒绝 {name} 的配对请求',
  'pair.failed': '配对审批失败，请稍后重试。',
  'pair.queueCount': '另有 {count} 个待处理',

  // 客户端类型与权限人性化文案
  'companion.kind.clipper': '浏览器剪藏扩展',
  'companion.kind.raycast': 'Raycast 扩展',
  'companion.kind.shortcuts': 'macOS 快捷指令',
  'companion.kind.custom': '伴随工具',
  'companion.scope.read': '读取素材库',
  'companion.scope.capture': '采集与入库',
  'companion.scope.tag': '编辑标签与标注',
  'companion.scope.full': '完整工作区权限',

  // 已配对伴随工具面板
  'clients.title': '已配对的伴随工具',
  'clients.subtitle': '浏览器扩展与本机工具使用来源绑定的哈希令牌鉴权，仅保存在本机且不参与同步或分享导出。',
  'clients.empty': '暂无已配对的伴随工具。可在 Weft Clipper 或 Raycast 中一键发起连接。',
  'clients.active': '已启用',
  'clients.revoked': '已吊销',
  'clients.lastUsed': '最近活跃 {time}',
  'clients.neverUsed': '尚未使用',
  'clients.pairedAt': '配对于 {date}',
  'clients.revoke': '吊销权限',
  'clients.revoking': '正在吊销…',
  'clients.revokedToast': '已吊销 {name} 的访问权限',
  'clients.loadError': '已配对的伴随工具列表暂时无法加载。',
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
