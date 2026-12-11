import { useEffect, useRef, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { useM20EditorT, type M20EditorCopyKey } from '../../i18n/m20EditorCopy'
import { parseFrontmatter, setProperty, type PropertyType, type PropertyValue } from './yamlFrontmatter'

export type PropertyPresetId = 'article' | 'design-spec' | 'video-script' | 'release'

interface PresetField {
  key: string
  type: PropertyType
  value: PropertyValue | ((today: string) => PropertyValue)
}

const PRESETS: Record<PropertyPresetId, { labelKey: M20EditorCopyKey; fields: PresetField[] }> = {
  article: {
    labelKey: 'props.presetArticle',
    fields: [
      { key: 'status', type: 'text', value: 'draft' },
      { key: 'author', type: 'text', value: '' },
      { key: 'published_at', type: 'date', value: (today) => today },
      { key: 'tags', type: 'tags', value: ['essay'] },
    ],
  },
  'design-spec': {
    labelKey: 'props.presetDesignSpec',
    fields: [
      { key: 'owner', type: 'text', value: '' },
      { key: 'status', type: 'text', value: 'review' },
      { key: 'figma', type: 'url', value: 'https://' },
      { key: 'ready', type: 'checkbox', value: false },
    ],
  },
  'video-script': {
    labelKey: 'props.presetVideoScript',
    fields: [
      { key: 'duration_sec', type: 'number', value: '60' },
      { key: 'channel', type: 'text', value: 'Bilibili' },
      { key: 'shoot_date', type: 'date', value: (today) => today },
      { key: 'tags', type: 'tags', value: ['video'] },
    ],
  },
  release: {
    labelKey: 'props.presetRelease',
    fields: [
      { key: 'version', type: 'text', value: 'v1.0.0' },
      { key: 'release_date', type: 'date', value: (today) => today },
      { key: 'approved', type: 'checkbox', value: false },
      { key: 'changelog', type: 'url', value: 'https://' },
    ],
  },
}

function localToday(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** Populates missing YAML properties for `presetId` without overwriting existing keys. */
export function applyPropertyPreset(markdown: string, presetId: PropertyPresetId, now = new Date()): string {
  const preset = PRESETS[presetId]
  if (!preset) return markdown
  const today = localToday(now)
  let next = markdown
  const existing = new Set(parseFrontmatter(next).properties.map((p) => p.key))
  for (const field of preset.fields) {
    if (existing.has(field.key)) continue
    const val = typeof field.value === 'function' ? field.value(today) : field.value
    next = setProperty(next, field.key, val, field.type)
    existing.add(field.key)
  }
  return next
}

interface PropertyPresetMenuProps {
  onApply: (presetId: PropertyPresetId, label: string) => void
  buttonClassName: string
}

export function PropertyPresetMenu({ onApply, buttonClassName }: PropertyPresetMenuProps) {
  const mt = useM20EditorT()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        type="button"
        data-testid="doc-properties-templates"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={buttonClassName}
      >
        <Sparkles className="h-3 w-3" />
        <span>{mt('props.templates')}</span>
      </button>
      {open && (
        <div
          role="menu"
          data-testid="doc-properties-templates-menu"
          aria-label={mt('props.templatesTitle')}
          className="weft-glass-float absolute top-7 right-0 z-40 min-w-[164px] rounded-[10px] border border-[var(--line-strong)] p-1 shadow-[var(--shadow-float)]"
        >
          <div className="px-2 py-1 text-[10px] font-semibold text-[var(--ink-3)]">
            {mt('props.templatesTitle')}
          </div>
          {(Object.keys(PRESETS) as PropertyPresetId[]).map((id) => {
            const label = mt(PRESETS[id].labelKey)
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                data-testid={`doc-properties-preset-${id}`}
                onClick={() => {
                  setOpen(false)
                  onApply(id, label)
                }}
                className="flex w-full items-center justify-between rounded-[7px] px-2 py-1.5 text-left text-[11px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
              >
                <span>{label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
