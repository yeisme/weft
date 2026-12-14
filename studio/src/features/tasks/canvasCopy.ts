import { useCallback } from 'react'
import { useI18nStore, type StudioLocale } from '../../i18n'

/**
 * Self-contained bilingual copy for the Phase 3A Spatial Canvas craft work. `src/i18n/**` belongs to
 * another lane, so new canvas strings live here with the same "en is the source of truth, zh-CN is
 * typed against it" contract used by `features/music/musicMetaCopy.ts`.
 */
export const canvasCopy = {
  'zh-CN': {
    nextStep: '生成落地蓝图',
    nextStepShort: '落地',
    nextStepAria: '下一步：从画布生成落地项目',
    nextStepHint: '把画布卡片与关联素材一键转成 Build 项目',
    nextStepBusy: '正在生成…',
    cardAria: '画布卡片：{title}',
    noteEditorAria: '便签内容',
    resizeAria: '调整卡片尺寸',
    nudgeUndo: '微调画布卡片位置',
    selectEdgeAria: '选中连线 {label}',
    edgeDeleteAria: '删除连线 {label}',
    toggleCollapseAria: '折叠或展开卡片 {title}',
    minimapHint: '拖动画布小地图可平移视图',
    batchColorToast: '已更新 {count} 张卡片的身份色',
    batchColorFailed: '{count} 张卡片改色失败，请重试',
    batchDuplicateFailed: '{count} 张卡片复制失败，请重试',
    batchColorUndo: '修改卡片身份色',
  },
  en: {
    nextStep: 'Create Build blueprint',
    nextStepShort: 'Build',
    nextStepAria: 'Next step: turn this canvas into a Build project',
    nextStepHint: 'Convert canvas cards and linked assets into a Build project',
    nextStepBusy: 'Creating…',
    cardAria: 'Canvas card: {title}',
    noteEditorAria: 'Sticky note body',
    resizeAria: 'Resize card',
    nudgeUndo: 'Nudge canvas card',
    selectEdgeAria: 'Select connector {label}',
    edgeDeleteAria: 'Delete connector {label}',
    toggleCollapseAria: 'Collapse or expand card {title}',
    minimapHint: 'Drag the canvas minimap to pan the view',
    batchColorToast: 'Recolored {count} cards',
    batchColorFailed: 'Recolor failed for {count} cards. Please retry.',
    batchDuplicateFailed: 'Duplicate failed for {count} cards. Please retry.',
    batchColorUndo: 'Recolor canvas cards',
  },
} as const

export type CanvasCopyKey = keyof (typeof canvasCopy)['zh-CN']
export type CanvasCopyT = (
  key: CanvasCopyKey,
  params?: Record<string, string | number>,
) => string

export function translateCanvasCopy(
  locale: StudioLocale,
  key: CanvasCopyKey,
  params?: Record<string, string | number>,
): string {
  const dict = canvasCopy[locale] ?? canvasCopy.en
  let text: string = dict[key] ?? canvasCopy.en[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) text = text.replaceAll(`{${k}}`, String(v))
  }
  return text
}

export function useCanvasCopyT(): CanvasCopyT {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    (key: CanvasCopyKey, params?: Record<string, string | number>) =>
      translateCanvasCopy(locale, key, params),
    [locale],
  )
}
