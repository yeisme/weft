import { useState } from 'react'
import { ArrowUpRight, GitBranch, Layers, Plus } from 'lucide-react'
import type { DesignSystemDTO, PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'

export interface ScreenTreeRailProps {
  screens: PrototypeScreenDTO[]
  activeScreenId: string
  designSystem?: DesignSystemDTO
  width?: number
  busy?: boolean
  onSelectScreen: (screenId: string) => void
  onAddScreen: (title: string) => void
  onGenerateVariants: (range: 'refine' | 'explore' | 'reimagine') => void
  onPromoteVariant: (variantId: string) => void
}

export function ScreenTreeRail({
  screens,
  activeScreenId,
  designSystem,
  width = 188,
  busy = false,
  onSelectScreen,
  onAddScreen,
  onGenerateVariants,
  onPromoteVariant,
}: ScreenTreeRailProps) {
  const t = useProtoPlaybookT()
  const locale = useI18nStore((s) => s.locale)
  const [adding, setAdding] = useState(false)
  const [newTitle, setNewTitle] = useState('')

  const roots = screens.filter((s) => !s.parent_screen_id)
  const variantsByParent = new Map<string, PrototypeScreenDTO[]>()
  for (const s of screens) {
    if (!s.parent_screen_id) continue
    const list = variantsByParent.get(s.parent_screen_id) ?? []
    list.push(s)
    variantsByParent.set(s.parent_screen_id, list)
  }

  const handleAdd = () => {
    const clean = newTitle.trim()
    if (!clean) return
    onAddScreen(clean)
    setNewTitle('')
    setAdding(false)
  }

  const colors = designSystem?.tokens?.colors ?? {}

  return (
    <aside
      data-testid="proto-screen-rail"
      style={{ width }}
      className="l8-screen-rail @container flex shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-rail)]"
    >
      <div className="border-b border-[var(--line)] p-3 space-y-2">
        <div className="flex items-center justify-between gap-1">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            <Layers className="h-3 w-3 shrink-0" />
            <span className="truncate">{t('proto.screensCount', { count: screens.length })}</span>
          </span>
          <Button
            size="xs"
            variant="ghost"
            data-testid="proto-add-screen-toggle"
            className="shrink-0 whitespace-nowrap"
            onClick={() => setAdding((v) => !v)}
          >
            <Plus className="h-3 w-3" />
            <span>{t('proto.addScreen')}</span>
          </Button>
        </div>

        {adding && (
          <div className="flex items-center gap-1">
            <input
              type="text"
              data-testid="proto-new-screen-input"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAdd()}
              placeholder={locale === 'zh-CN' ? '屏幕名称…' : 'Screen name…'}
              className="h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)] outline-none"
            />
            <Button size="xs" variant="primary" data-testid="proto-new-screen-submit" onClick={handleAdd}>
              +
            </Button>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {roots.map((scr, idx) => {
          const active = scr.id === activeScreenId
          const variants = variantsByParent.get(scr.id) ?? []
          return (
            <div key={scr.id} className="space-y-1">
              <button
                type="button"
                data-testid={`proto-screen-item-${scr.slug}`}
                onClick={() => onSelectScreen(scr.id)}
                className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors duration-[var(--dur-micro)] cursor-pointer ${
                  active
                    ? 'bg-[var(--bg-active)] font-medium text-[var(--ink)]'
                    : 'text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  <span className="font-mono text-[10px] text-[var(--ink-3)]">{idx + 1}</span>
                  <span className="truncate">{scr.title}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-[var(--ink-3)]">v{scr.revision}</span>
              </button>

              {variants.map((v) => {
                const vActive = v.id === activeScreenId
                return (
                  <div
                    key={v.id}
                    data-testid={`proto-variant-item-${v.slug}`}
                    onClick={() => onSelectScreen(v.id)}
                    className={`ml-3 flex cursor-pointer items-center justify-between gap-1.5 rounded-[7px] border px-2 py-1 text-[11px] transition-colors ${
                      vActive
                        ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-1">
                      <GitBranch className="h-3 w-3 shrink-0 text-[var(--signal)]" />
                      <span className="truncate">{v.title}</span>
                    </span>
                    <button
                      type="button"
                      title={t('proto.promoteVariant')}
                      data-testid={`proto-promote-${v.id}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        onPromoteVariant(v.id)
                      }}
                      className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[var(--bg-well)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)] cursor-pointer"
                    >
                      <ArrowUpRight className="h-2.5 w-2.5" />
                      <span>{t('proto.promoteVariant')}</span>
                    </button>
                  </div>
                )
              })}
            </div>
          )
        })}
      </div>

      <div className="border-t border-[var(--line)] p-3 space-y-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
          {t('proto.variants')}
        </div>
        <div className="grid grid-cols-3 gap-1 @max-[179px]:grid-cols-1">
          {(['refine', 'explore', 'reimagine'] as const).map((range) => (
            <Button
              key={range}
              size="xs"
              variant="secondary"
              disabled={busy}
              data-testid={`proto-variant-btn-${range}`}
              onClick={() => onGenerateVariants(range)}
              className="px-1 text-[10px]"
            >
              <span>{range}</span>
            </Button>
          ))}
        </div>

        {designSystem && (
          <div className="flex items-center justify-between gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 py-1.5">
            <span className="truncate text-[10px] font-medium text-[var(--ink-2)]">
              {designSystem.name}
            </span>
            <div className="flex shrink-0 items-center gap-1">
              {[colors.bg, colors.primary, colors.ink]
                .filter(Boolean)
                .map((hex, idx) => (
                  <span
                    key={`${hex}-${idx}`}
                    style={{ backgroundColor: hex }}
                    className="h-2.5 w-2.5 rounded-full border border-[var(--line-strong)]"
                  />
                ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
