import { useMemo } from 'react'
import { Plus, Sparkles } from 'lucide-react'
import { Badge } from '../../../components/ui/Badge'

interface SnippetItem {
  id: string
  group: string
  label: string
  noteZh?: string
  insertText: string
  tone?: 'neutral' | 'emerald' | 'amber' | 'danger'
}

interface RealTextureEntry {
  id?: string
  en?: string
  'zh-CN'?: string
}

interface RealTextureRecipe {
  texture_fragments?: RealTextureEntry[]
  negative_blacklist?: RealTextureEntry[]
}

interface RefsheetSpec {
  canvas?: string
  panels?: string[]
  gutter?: string
  crop_line?: string
  cross_panel_lock?: string[]
  owner_note_zh?: string
}

interface SnippetPanelProps {
  extensions?: Record<string, unknown>
  readOnly?: boolean
  onInsert: (text: string) => void
}

export function extractExtensionSnippets(
  extensions?: Record<string, unknown>,
): SnippetItem[] {
  if (!extensions) return []
  const items: SnippetItem[] = []

  const rt = extensions.realtexture_recipe as RealTextureRecipe | undefined
  if (rt && typeof rt === 'object') {
    for (const frag of rt.texture_fragments ?? []) {
      if (!frag.en) continue
      items.push({
        id: `rt-frag-${frag.id || frag.en.slice(0, 16)}`,
        group: 'realtexture · fragments',
        label: frag.id || 'texture_fragment',
        noteZh: frag['zh-CN'],
        insertText: frag.en,
        tone: 'emerald',
      })
    }
    for (const neg of rt.negative_blacklist ?? []) {
      if (!neg.en) continue
      items.push({
        id: `rt-neg-${neg.id || neg.en.slice(0, 16)}`,
        group: 'realtexture · negative blacklist',
        label: neg.id || 'negative_rule',
        noteZh: neg['zh-CN'],
        insertText: neg.en,
        tone: 'danger',
      })
    }
  }

  const refsheet = extensions.refsheet_spec as RefsheetSpec | undefined
  if (refsheet && typeof refsheet === 'object') {
    if (refsheet.canvas) {
      items.push({
        id: 'refsheet-canvas',
        group: 'refsheet_spec',
        label: 'canvas',
        noteZh: refsheet.owner_note_zh,
        insertText: refsheet.canvas,
        tone: 'neutral',
      })
    }
    if (refsheet.crop_line) {
      items.push({
        id: 'refsheet-crop',
        group: 'refsheet_spec',
        label: 'crop_line',
        insertText: refsheet.crop_line,
        tone: 'neutral',
      })
    }
    if (refsheet.gutter) {
      items.push({
        id: 'refsheet-gutter',
        group: 'refsheet_spec',
        label: 'gutter',
        insertText: refsheet.gutter,
        tone: 'neutral',
      })
    }
    for (const [idx, panel] of (refsheet.panels ?? []).entries()) {
      items.push({
        id: `refsheet-panel-${idx}`,
        group: 'refsheet_spec · panels',
        label: `panel_${idx + 1}`,
        insertText: panel,
        tone: 'neutral',
      })
    }
    if (refsheet.cross_panel_lock && refsheet.cross_panel_lock.length > 0) {
      items.push({
        id: 'refsheet-locks',
        group: 'refsheet_spec',
        label: 'cross_panel_lock (all)',
        insertText: refsheet.cross_panel_lock.join(', '),
        tone: 'amber',
      })
    }
  }

  return items
}

export function SnippetPanel({ extensions, readOnly = false, onInsert }: SnippetPanelProps) {
  const snippets = useMemo(() => extractExtensionSnippets(extensions), [extensions])

  const grouped = useMemo(() => {
    const map = new Map<string, SnippetItem[]>()
    for (const item of snippets) {
      const list = map.get(item.group) ?? []
      list.push(item)
      map.set(item.group, list)
    }
    return Array.from(map.entries())
  }, [snippets])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 py-2">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          <Sparkles className="h-3.5 w-3.5" />
          Extension Snippets
        </span>
        <span className="font-mono text-[10px] text-[var(--text-muted)]">read-only</span>
      </div>

      {grouped.length === 0 ? (
        <div className="px-3 pb-4 text-[11px] leading-relaxed text-[var(--text-muted)]">
          No <code>realtexture_recipe</code> or <code>refsheet_spec</code> extensions declared in{' '}
          <code>solution.json</code>.
        </div>
      ) : (
        <div className="flex-1 space-y-3 overflow-y-auto px-3 pb-4">
          {grouped.map(([group, list]) => (
            <div key={group} className="space-y-1.5">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                {group}
              </div>
              {list.map((snip) => (
                <div
                  key={snip.id}
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <Badge tone={snip.tone ?? 'neutral'} className="min-w-0 truncate font-mono">
                      {snip.label}
                    </Badge>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => onInsert(snip.insertText)}
                      title="Insert canonical English text at cursor"
                      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="h-2.5 w-2.5 shrink-0" />
                      Insert EN
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--text-secondary)]">
                    {snip.insertText}
                  </p>
                  {snip.noteZh && (
                    <p className="mt-1 text-[10px] leading-snug text-[var(--text-muted)]">
                      {snip.noteZh}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
