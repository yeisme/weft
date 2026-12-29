import type { ReactNode } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Download,
  FileDown,
  History,
  Languages,
  Layers,
  LayoutTemplate,
  ListChecks,
  Pilcrow,
  Search,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react'
import type { OverflowAction, OverflowActionId } from './BuildHeaderOverflowMenu'

export interface BuildOverflowContext {
  /** Closes the ⋯ menu before each action runs. */
  closeMenu: () => void
  projectStage: string
  projectAssetCount: number
  readOnly: boolean
  syncingTasks: boolean
  runningSkill: boolean
  synthesizingPrototype?: boolean
  hasToPrototype?: boolean
  canFormat: boolean
  formatBarOpen: boolean
  hasExportModal: boolean
  hasFindReplace: boolean
  hasScrollToBottom: boolean
  labels: {
    language: string
    appearance: string
    linkedAssets: string
    syncTasks: string
    toPrototype?: string
    export: string
    exportModal: string
    find: string
    jumpTop: string
    jumpBottom: string
    formatBar: string
    history: string
    editSummary: string
    runSkill: string
    promoteMonetize: string
    delete: string
  }
  actions: {
    onLanguage: () => void
    onAppearance: () => void
    onLinkedAssets: () => void
    onSyncTasks: () => void
    onToPrototype?: () => void
    onExport: () => void
    onExportModal: () => void
    onFind: () => void
    onJumpTop: () => void
    onJumpBottom: () => void
    onToggleFormatBar: () => void
    onHistory: () => void
    onToggleSummary: () => void
    onRunSkill: () => void
    onPromoteMonetize: () => void
    onDelete: () => void
  }
}

const item = (id: OverflowActionId, label: string, icon: ReactNode, onSelect: () => void, extra?: Partial<OverflowAction>): OverflowAction => ({ id, label, icon, onSelect, ...extra })

/** What `⋯` holds, in the order a writer needs it: the page, the words, what they can become, a copy, and the way out. */
export function buildOverflowActions(ctx: BuildOverflowContext): OverflowAction[][] {
  const { labels: l, actions: a } = ctx
  const close = (fn: () => void) => () => {
    ctx.closeMenu()
    fn()
  }
  const drafting = ctx.projectStage === 'idea' || ctx.projectStage === 'building'
  return [
    [
      ...(ctx.hasFindReplace ? [item('find', l.find, <Search size={16} />, close(a.onFind))] : []),
      item('format', l.formatBar, <Type size={16} />, close(a.onToggleFormatBar), { checked: ctx.formatBarOpen, disabled: !ctx.canFormat }),
      item('typography', l.appearance, <span data-testid="build-header-typography" className="text-[14px] font-semibold">Aa</span>, close(a.onAppearance), { triggerId: 'build-typography-trigger' }),
      item('language', l.language, <Languages size={16} />, close(a.onLanguage), { triggerId: 'build-language-trigger' }),
      item('assets', l.linkedAssets, <Layers size={16} />, close(a.onLinkedAssets), {
        trailing: ctx.projectAssetCount > 0 ? <span className="text-[12px] tabular-nums text-[var(--ink-3)]">{ctx.projectAssetCount}</span> : undefined,
      }),
      item('summary', l.editSummary, <Pilcrow size={16} />, close(a.onToggleSummary), { disabled: ctx.readOnly }),
      item('history', l.history, <History size={16} />, close(a.onHistory)),
    ],
    [
      item('sync', l.syncTasks, <ListChecks size={16} />, close(a.onSyncTasks), { disabled: ctx.readOnly || ctx.syncingTasks }),
      ...(ctx.hasToPrototype && a.onToPrototype && l.toPrototype
        ? [item('toPrototype', l.toPrototype, <LayoutTemplate size={16} />, close(a.onToPrototype), { disabled: ctx.readOnly || Boolean(ctx.synthesizingPrototype) })]
        : []),
      ...(ctx.readOnly ? [] : [item('skill', l.runSkill, <Sparkles size={16} />, close(a.onRunSkill), { disabled: ctx.runningSkill })]),
      // Offered while the work is still being built. Once it is realized the row's own button is the next step.
      ...(!ctx.readOnly && drafting ? [item('monetize', l.promoteMonetize, <ArrowRight size={16} />, close(a.onPromoteMonetize))] : []),
    ],
    [
      item('export', l.export, <FileDown size={16} />, close(a.onExport)),
      ...(ctx.hasExportModal ? [item('exportModal', l.exportModal, <Download size={16} />, close(a.onExportModal))] : []),
      item('jumpTop', l.jumpTop, <ArrowUpToLine size={16} />, close(a.onJumpTop)),
      ...(ctx.hasScrollToBottom ? [item('jumpBottom', l.jumpBottom, <ArrowDownToLine size={16} />, close(a.onJumpBottom))] : []),
    ],
    ctx.readOnly ? [] : [item('delete', l.delete, <Trash2 size={16} />, close(a.onDelete), { danger: true })],
  ]
}
