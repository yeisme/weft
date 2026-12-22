import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

/**
 * Shared bilingual copy for Wave 1B — Image Region Pin & Tagging, Pixel Loupe eyedropper,
 * and Companion Pairing UI. `en` is the source of truth for keys; `zhCN` is typed against it.
 */
const en = {
  // Lightbox tools & shortcuts
  'tools.regionToggle': 'Annotate regions (R)',
  'tools.regionActive': 'Region pin active — click to pin or drag to box (Esc to exit)',
  'tools.loupeToggle': 'Pixel loupe eyedropper (I)',
  'tools.loupeActive': 'Pixel loupe active — click copies HEX, Shift+Click copies OKLCH',
  'tools.exit': 'Exit tool',

  // Region overlay & editor popover
  'region.overlayAria': 'Image region annotations',
  'region.kindPin': 'Pin',
  'region.kindRect': 'Region',
  'region.defaultLabel': 'Region {index}',
  'region.defaultPinLabel': 'Pin {index}',
  'region.editorTitleNew': 'New region annotation',
  'region.editorTitleEdit': 'Edit region annotation',
  'region.label': 'Label',
  'region.labelPlaceholder': 'e.g. Hero CTA, Nav bar, Accent colour',
  'region.tags': 'Tags',
  'region.tagsPlaceholder': 'nav, cta, typography',
  'region.note': 'Note',
  'region.notePlaceholder': 'What stands out in this detail?',
  'region.color': 'Accent swatch',
  'region.colorNone': 'No colour',
  'region.save': 'Save',
  'region.cancel': 'Cancel',
  'region.delete': 'Delete region',
  'region.saved': 'Region saved',
  'region.deleted': 'Region deleted',
  'region.saveFailed': 'Could not save region',
  'region.deleteFailed': 'Could not delete region',

  // Inspector regions section
  'regions.heading': 'Regions',
  'regions.count': '{count}',
  'regions.empty': 'No regions pinned yet. Press R in Quick Look to pin a detail or box an area.',
  'regions.addInLightbox': 'Pin region',
  'regions.focusAria': 'Focus region {label}',
  'regions.copyRef': 'Copy weft:// link',
  'regions.copiedRef': 'Copied {ref}',
  'regions.mentionAgent': 'Ask @Agent',
  'regions.mentionPrompt': 'Analyze the detail {mention} in this image:',
  'regions.mentionSent': 'Sent region to Agent',
  'regions.loadError': 'Regions could not be loaded.',
  'regions.retry': 'Retry',

  // Pixel loupe eyedropper
  'loupe.aria': 'Pixel loupe preview',
  'loupe.hint': 'Click HEX · Shift+Click OKLCH',
  'loupe.copied': 'Copied {value}',
  'loupe.copyHex': 'Copy HEX',
  'loupe.copyOklch': 'Copy OKLCH',
  'loupe.copyRgb': 'Copy RGB',
  'loupe.findSimilar': 'Find similar colour',
  'loupe.saveSwatch': 'Save swatch',
  'loupe.swatchSaved': 'Saved swatch {hex}',
  'loupe.taintedTitle': 'Pixel sampling unavailable',
  'loupe.taintedBody': 'This image comes from a cross-origin source, so the browser blocks reading individual pixels.',
  'loupe.close': 'Close eyedropper',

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
  'tools.regionToggle': '局部标注（R）',
  'tools.regionActive': '局部标注已开启 — 点击落点或拖拽框选（按 Esc 退出）',
  'tools.loupeToggle': '像素取色放大镜（I）',
  'tools.loupeActive': '取色放大镜已开启 — 单击复制 HEX，Shift+单击复制 OKLCH',
  'tools.exit': '退出工具',

  // 区域标注浮层与编辑气泡
  'region.overlayAria': '图像局部标注层',
  'region.kindPin': '点标',
  'region.kindRect': '框选',
  'region.defaultLabel': '局部 {index}',
  'region.defaultPinLabel': '标点 {index}',
  'region.editorTitleNew': '新建局部标注',
  'region.editorTitleEdit': '编辑局部标注',
  'region.label': '名称',
  'region.labelPlaceholder': '例如：主视觉按钮、顶栏排版、主色块',
  'region.tags': '标签',
  'region.tagsPlaceholder': 'nav, cta, typography',
  'region.note': '批注',
  'region.notePlaceholder': '记录这个局部的设计细节或灵感点',
  'region.color': '关联色板',
  'region.colorNone': '无关联色',
  'region.save': '保存',
  'region.cancel': '取消',
  'region.delete': '删除标注',
  'region.saved': '已保存局部标注',
  'region.deleted': '已删除局部标注',
  'region.saveFailed': '局部标注保存失败',
  'region.deleteFailed': '局部标注删除失败',

  // 检视栏局部标注列表
  'regions.heading': '局部标注',
  'regions.count': '{count}',
  'regions.empty': '暂无局部标注。在快速查看中按 R 点击落点或拖拽框选区域。',
  'regions.addInLightbox': '添加标注',
  'regions.focusAria': '定位至局部 {label}',
  'regions.copyRef': '复制 weft:// 引用',
  'regions.copiedRef': '已复制 {ref}',
  'regions.mentionAgent': '@Agent 剖析',
  'regions.mentionPrompt': '请剖析这张图中的局部 {mention}：',
  'regions.mentionSent': '已将局部引用发送至 Agent',
  'regions.loadError': '局部标注暂时无法加载。',
  'regions.retry': '重试',

  // 像素取色放大镜
  'loupe.aria': '像素放大镜预览',
  'loupe.hint': '单击 HEX · Shift+单击 OKLCH',
  'loupe.copied': '已复制 {value}',
  'loupe.copyHex': '复制 HEX',
  'loupe.copyOklch': '复制 OKLCH',
  'loupe.copyRgb': '复制 RGB',
  'loupe.findSimilar': '按此色找相似',
  'loupe.saveSwatch': '存为色板标注',
  'loupe.swatchSaved': '已保存色板 {hex}',
  'loupe.taintedTitle': '无法采样当前图片像素',
  'loupe.taintedBody': '该图片来自跨域来源，浏览器已禁止读取单像素数据。',
  'loupe.close': '关闭取色放大镜',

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
