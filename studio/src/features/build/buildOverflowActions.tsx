import type { ReactNode } from 'react'
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUpToLine,
  Download,
  History,
  Languages,
  Layers,
  LayoutTemplate,
  ListChecks,
  Pilcrow,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react'
import type { OverflowAction, OverflowActionId } from './BuildHeaderOverflowMenu'

/**
 * The `⋯` overflow list of the single-row Build header (#25). Kept in its own module so every P1/P2
 * action stays reachable from the menu while it is hidden from the row itself.
 */
export interface BuildOverflowContext {
  /** Closes the ⋯ menu before each action runs, exactly as the inline list did. */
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

const item = (id: OverflowActionId, label: string, icon: ReactNode, onSelect: () => void, extra?: Partial<OverflowAction>): OverflowAction => ({
  id,
  label,
  icon,
  onSelect,
  ...extra,
})

export function buildOverflowActions(ctx: BuildOverflowContext): OverflowAction[] {
  const { labels: l, actions: a } = ctx
  const close =
    (fn: () => void) =>
    () => {
      ctx.closeMenu()
      fn()
    }
  return [
    item('language', l.language, <Languages className="h-3.5 w-3.5" />, close(a.onLanguage)),
    item('assets', l.linkedAssets, <Layers className="h-3.5 w-3.5" />, close(a.onLinkedAssets), {
      trailing: <span className="font-mono text-[10px] tabular-nums text-[var(--ink-3)]">{ctx.projectAssetCount}</span>,
    }),
    item('sync', l.syncTasks, <ListChecks className="h-3.5 w-3.5" />, close(a.onSyncTasks), { disabled: ctx.readOnly || ctx.syncingTasks }),
    ...(ctx.hasToPrototype && a.onToPrototype && l.toPrototype
      ? [
          item('toPrototype', l.toPrototype, <LayoutTemplate className="h-3.5 w-3.5 text-[var(--signal)]" />, close(a.onToPrototype), {
            disabled: ctx.readOnly || Boolean(ctx.synthesizingPrototype),
          }),
        ]
      : []),
    item('export', l.export, <Download className="h-3.5 w-3.5" />, close(a.onExport)),
    ...(ctx.hasExportModal ? [item('exportModal', l.exportModal, <Download className="h-3.5 w-3.5" />, close(a.onExportModal))] : []),
    ...(ctx.hasFindReplace ? [item('find', l.find, <Search className="h-3.5 w-3.5" />, close(a.onFind))] : []),
    item('jumpTop', l.jumpTop, <ArrowUpToLine className="h-3.5 w-3.5" />, close(a.onJumpTop)),
    ...(ctx.hasScrollToBottom ? [item('jumpBottom', l.jumpBottom, <ArrowDownToLine className="h-3.5 w-3.5" />, close(a.onJumpBottom))] : []),
    item('format', l.formatBar, <Pilcrow className="h-3.5 w-3.5" />, close(a.onToggleFormatBar), {
      trailing: <span className="font-mono text-[10px] text-[var(--ink-3)]">{ctx.formatBarOpen ? '●' : '○'}</span>,
      disabled: !ctx.canFormat,
    }),
    item('history', l.history, <History className="h-3.5 w-3.5" />, close(a.onHistory)),
    item('summary', l.editSummary, <Pilcrow className="h-3.5 w-3.5" />, close(a.onToggleSummary), { disabled: ctx.readOnly }),
    ...(!ctx.readOnly
      ? [
          item('skill', l.runSkill, <Sparkles className="h-3.5 w-3.5 text-[var(--signal)]" />, close(a.onRunSkill), { disabled: ctx.runningSkill }),
          // Promotion is offered only while the work is still being built; once it is realized the
          // header's single publish CTA (→ /monetize) is the next step, so the menu must not duplicate it.
          ...(ctx.projectStage === 'idea' || ctx.projectStage === 'building'
            ? [item('monetize', l.promoteMonetize, <ArrowRight className="h-3.5 w-3.5" />, close(a.onPromoteMonetize))]
            : []),
          item('delete', l.delete, <Trash2 className="h-3.5 w-3.5" />, close(a.onDelete), { danger: true }),
        ]
      : []),
  ]
}
