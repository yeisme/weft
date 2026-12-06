import { useState } from 'react'
import { Layers, ListTree, Sparkles } from 'lucide-react'
import type { RoleDTO, SolutionKeyDTO } from '../../api/types.gen'
import type { DesignerMode } from '../../app/router'
import { useI18n } from '../../i18n'
import { OutlinePanel } from './PromptEditor/outline'
import { SnippetPanel } from './PromptEditor/SnippetPanel'
import { RoleRail } from './RoleRail'

export type DesignerSidebarTab = 'roles' | 'outline' | 'snippets'

interface DesignerSidebarProps {
  mode: DesignerMode
  solutionKey: SolutionKeyDTO
  roles: RoleDTO[]
  activeRole: string
  activeLocale: string
  text: string
  lockedIds: readonly string[]
  extensions?: Record<string, unknown>
  readOnly: boolean
  onSelectRole: (roleName: string, locale: string) => void
  onJump: (offset: number) => void
  onReorder: (nextText: string) => void
  onToggleLock: (sectionId: string) => void
  onInsertSnippet: (snippet: string) => void
}

export function DesignerSidebar({
  mode,
  solutionKey,
  roles,
  activeRole,
  activeLocale,
  text,
  lockedIds,
  extensions,
  readOnly,
  onSelectRole,
  onJump,
  onReorder,
  onToggleLock,
  onInsertSnippet,
}: DesignerSidebarProps) {
  const { t } = useI18n()
  const [tab, setTab] = useState<DesignerSidebarTab>('roles')
  const effectiveTab: DesignerSidebarTab = mode === 'prompt' ? tab : 'roles'

  return (
    <aside className="flex h-full min-h-0 flex-col bg-[var(--bg-panel)]">
      {/* Unified Tab Bar: Roles | Outline | Snippets */}
      <div
        role="tablist"
        aria-label="Designer workbench sidebar"
        className="flex shrink-0 items-center gap-1 border-b border-[var(--border-hairline)] px-2 py-1.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={effectiveTab === 'roles'}
          onClick={() => setTab('roles')}
          className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
            effectiveTab === 'roles'
              ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
          }`}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span className="truncate">{t('designer.tabRoles')}</span>
          <span className="font-mono text-[9px] opacity-70">{roles.length}</span>
        </button>

        {mode === 'prompt' && (
          <>
            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'outline'}
              onClick={() => setTab('outline')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                effectiveTab === 'outline'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <ListTree className="h-3 w-3 shrink-0" />
              <span className="truncate">{t('designer.tabOutline')}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={effectiveTab === 'snippets'}
              onClick={() => setTab('snippets')}
              className={`flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                effectiveTab === 'snippets'
                  ? 'bg-[var(--bg-active)] text-[var(--text-primary)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Sparkles className="h-3 w-3 shrink-0" />
              <span className="truncate">{t('designer.tabSnippets')}</span>
            </button>
          </>
        )}
      </div>

      {/* Active Tab Content */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {effectiveTab === 'roles' && (
          <RoleRail
            embedded
            solutionKey={solutionKey}
            roles={roles}
            activeRole={activeRole}
            activeLocale={activeLocale}
            onSelect={onSelectRole}
          />
        )}

        {effectiveTab === 'outline' && mode === 'prompt' && (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <OutlinePanel
              text={text}
              lockedIds={lockedIds}
              readOnly={readOnly}
              onJump={onJump}
              onReorder={onReorder}
              onToggleLock={onToggleLock}
            />
          </div>
        )}

        {effectiveTab === 'snippets' && mode === 'prompt' && (
          <SnippetPanel
            extensions={extensions}
            readOnly={readOnly}
            onInsert={onInsertSnippet}
          />
        )}
      </div>
    </aside>
  )
}
