import { useMemo } from 'react'
import { useI18nStore, type StudioLocale } from './index'

export const PROTO_PLAYBOOK_EN = {
  // Prototypes hub & workbench
  'proto.title': 'Prototypes',
  'proto.tabDesignSystems': 'Design systems',
  'proto.newBtn': 'New prototype',
  'proto.kindAll': 'All',
  'proto.kindPrototype': 'Prototype',
  'proto.kindDeck': 'Deck',
  'proto.kindDecisionRoom': 'Decision page',
  'proto.kindVisualKit': 'Visual kit',
  'proto.kindMicroTool': 'Small tool',
  'proto.screensCount': '{count} screens',
  'proto.emptyTitle': 'No prototypes yet',
  'proto.emptyDesc': 'Say what it should do and get screens you can click through.',
  'proto.createModalTitle': 'New prototype',
  'proto.fieldTitle': 'Name',
  'proto.fieldKind': 'Kind',
  'proto.fieldDevice': 'Seen on',
  'proto.fieldDesignSystem': 'Design system',
  'proto.fieldBrief': 'What should it do?',
  'proto.createSubmit': 'Make it',
  'proto.deviceDesktop': 'Desktop',
  'proto.deviceTablet': 'Tablet',
  'proto.deviceMobile': 'Mobile',
  'proto.stateDefault': 'Default',
  'proto.stateLoading': 'Loading',
  'proto.stateEmpty': 'Empty',
  'proto.stateError': 'Error',
  'proto.pinMode': 'Note on the screen',
  'proto.playMode': 'Play',
  'proto.exitPlay': 'Stop',
  'proto.syncCanvas': 'Put on the canvas',
  'proto.handoff': 'Hand over',
  'proto.distill': 'Keep in the Playbook',
  'proto.addScreen': 'New screen',
  'proto.tabAgent': 'Change',
  'proto.tabTweaks': 'Tweaks',
  'proto.tabPins': 'Notes',
  'proto.tabCode': 'Code',
  'proto.strippedWarn': 'Stopped {count} scripts from other sites',
  'proto.iteratePlaceholder': 'Say what should be different',
  'proto.applyEdit': 'Apply',
  'proto.applyQueuedPins': 'Work through {count} notes',
  'proto.saveTweaks': 'Save',
  'proto.noTweaks': 'Nothing on this screen can be tweaked.',
  'proto.pinPromptPlaceholder': 'What should change on this element?',
  'proto.saveHtml': 'Save',
  'proto.handoffTitle': 'Files for whoever builds it',
  'proto.copyFile': 'Copy',
  'proto.copied': 'Copied',
  'proto.syncedCanvas': '{count} screens are on the canvas',
  'proto.distilledToast': '{count} suggestions are in the inbox of the Playbook',

  // Design System Studio
  'ds.importBtn': 'Import DESIGN.md',
  'ds.copyMd': 'Copy DESIGN.md',
  'ds.copyCss': 'Copy tokens.css',
  'ds.specimenTitle': 'How it looks',
  'ds.extractModalTitle': 'New design system',
  'ds.extractQuery': 'Take the colours from (optional)',
  'ds.importMdPlaceholder': 'Paste a DESIGN.md',
  'ds.extractSubmit': 'Make it',

  // Designer Playbook
  'pb.title': 'Playbook',
  'pb.useCount': '{count} uses',
} as const

export type ProtoPlaybookKey = keyof typeof PROTO_PLAYBOOK_EN

export const PROTO_PLAYBOOK_ZH_CN: Record<ProtoPlaybookKey, string> = {
  'proto.title': '原型',
  'proto.tabDesignSystems': '设计系统',
  'proto.newBtn': '新建原型',
  'proto.kindAll': '全部',
  'proto.kindPrototype': '交互原型',
  'proto.kindDeck': '演示稿',
  'proto.kindDecisionRoom': '决策页',
  'proto.kindVisualKit': '视觉包',
  'proto.kindMicroTool': '小工具',
  'proto.screensCount': '{count} 个界面',
  'proto.emptyTitle': '还没有原型',
  'proto.emptyDesc': '说一句要做什么，就能得到可以点的界面。',
  'proto.createModalTitle': '新建原型',
  'proto.fieldTitle': '名字',
  'proto.fieldKind': '做成什么',
  'proto.fieldDevice': '在哪里看',
  'proto.fieldDesignSystem': '用哪套设计',
  'proto.fieldBrief': '想做什么',
  'proto.createSubmit': '做出来',
  'proto.deviceDesktop': '电脑',
  'proto.deviceTablet': '平板',
  'proto.deviceMobile': '手机',
  'proto.stateDefault': '默认',
  'proto.stateLoading': '加载中',
  'proto.stateEmpty': '空的',
  'proto.stateError': '出错',
  'proto.pinMode': '在画面上批注',
  'proto.playMode': '演示',
  'proto.exitPlay': '退出演示',
  'proto.syncCanvas': '放到画布',
  'proto.handoff': '交给开发',
  'proto.distill': '存进沉淀库',
  'proto.addScreen': '新建界面',
  'proto.tabAgent': '修改',
  'proto.tabTweaks': '微调',
  'proto.tabPins': '批注',
  'proto.tabCode': '源码',
  'proto.strippedWarn': '拦下了 {count} 个外部脚本',
  'proto.iteratePlaceholder': '想改哪里，直接说',
  'proto.applyEdit': '应用',
  'proto.applyQueuedPins': '按 {count} 条批注修改',
  'proto.saveTweaks': '保存',
  'proto.noTweaks': '这个界面没有可以微调的地方。',
  'proto.pinPromptPlaceholder': '这个元素希望怎么调整？',
  'proto.saveHtml': '保存',
  'proto.handoffTitle': '交给开发的文件',
  'proto.copyFile': '复制',
  'proto.copied': '已复制',
  'proto.syncedCanvas': '已把 {count} 个界面放到画布',
  'proto.distilledToast': '已把 {count} 条建议放进沉淀库的收件箱',
  'ds.importBtn': '导入 DESIGN.md',
  'ds.copyMd': '复制 DESIGN.md',
  'ds.copyCss': '复制 tokens.css',
  'ds.specimenTitle': '样张',
  'ds.extractModalTitle': '新建设计系统',
  'ds.extractQuery': '从哪些素材取色（可不填）',
  'ds.importMdPlaceholder': '粘贴一份 DESIGN.md',
  'ds.extractSubmit': '生成',

  'pb.title': '沉淀库',
  'pb.useCount': '复用 {count} 次',
}

function interpolate(tpl: string, vars?: Record<string, string | number>): string {
  if (!vars) return tpl
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? String(vars[k]) : `{${k}}`))
}

export function translateProtoPlaybook(
  locale: StudioLocale,
  key: ProtoPlaybookKey,
  vars?: Record<string, string | number>,
): string {
  const dict = locale === 'zh-CN' ? PROTO_PLAYBOOK_ZH_CN : PROTO_PLAYBOOK_EN
  return interpolate(dict[key] ?? PROTO_PLAYBOOK_EN[key], vars)
}

export function useProtoPlaybookT() {
  const locale = useI18nStore((s) => s.locale)
  return useMemo(
    () => (key: ProtoPlaybookKey, vars?: Record<string, string | number>) =>
      translateProtoPlaybook(locale, key, vars),
    [locale],
  )
}
