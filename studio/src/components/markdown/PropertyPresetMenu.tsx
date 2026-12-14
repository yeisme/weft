import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Plus, Sparkles, Trash2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useM20EditorT, type M20EditorCopyKey } from '../../i18n/m20EditorCopy'
import { IconPickerPopover, WeftIconDisplay } from '../icons/IconPicker'
import { parseFrontmatter, setProperty, type PropertyType, type PropertyValue } from './yamlFrontmatter'

export type PropertyPresetId = 'article' | 'design-spec' | 'video-script' | 'release'

export interface PresetField {
  key: string
  type: PropertyType
  value: PropertyValue | ((today: string) => PropertyValue)
}

export interface CustomPropertyPreset {
  id: string
  label: string
  icon?: string
  fields: Array<{ key: string; type: PropertyType; value: PropertyValue }>
}

const CUSTOM_YAML_PRESETS_KEY = 'weft-yaml-custom-presets'

function loadCustomYamlPresets(): CustomPropertyPreset[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(CUSTOM_YAML_PRESETS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (x): x is CustomPropertyPreset =>
        Boolean(x) &&
        typeof x.id === 'string' &&
        typeof x.label === 'string' &&
        Array.isArray(x.fields),
    )
  } catch {
    return []
  }
}

function saveCustomYamlPresets(items: CustomPropertyPreset[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_YAML_PRESETS_KEY, JSON.stringify(items))
    }
  } catch {
    // Ignore storage errors.
  }
}

const PRESETS: Record<PropertyPresetId, { labelKey: M20EditorCopyKey; icon: string; fields: PresetField[] }> = {
  article: {
    labelKey: 'props.presetArticle',
    icon: 'lucide:file-text',
    fields: [
      { key: 'status', type: 'text', value: 'draft' },
      { key: 'author', type: 'text', value: '' },
      { key: 'published_at', type: 'date', value: (today) => today },
      { key: 'tags', type: 'tags', value: ['essay'] },
    ],
  },
  'design-spec': {
    labelKey: 'props.presetDesignSpec',
    icon: 'lucide:compass',
    fields: [
      { key: 'owner', type: 'text', value: '' },
      { key: 'status', type: 'text', value: 'review' },
      { key: 'figma', type: 'url', value: 'https://' },
      { key: 'ready', type: 'checkbox', value: false },
    ],
  },
  'video-script': {
    labelKey: 'props.presetVideoScript',
    icon: 'lucide:film',
    fields: [
      { key: 'duration_sec', type: 'number', value: '60' },
      { key: 'channel', type: 'text', value: 'Bilibili' },
      { key: 'shoot_date', type: 'date', value: (today) => today },
      { key: 'tags', type: 'tags', value: ['video'] },
    ],
  },
  release: {
    labelKey: 'props.presetRelease',
    icon: 'lucide:rocket',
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

export function applyCustomPropertyPreset(markdown: string, preset: CustomPropertyPreset): string {
  let next = markdown
  const existing = new Set(parseFrontmatter(next).properties.map((p) => p.key))
  for (const field of preset.fields) {
    if (existing.has(field.key)) continue
    next = setProperty(next, field.key, field.value, field.type)
    existing.add(field.key)
  }
  return next
}

interface PropertyPresetMenuProps {
  doc?: string
  onApply: (presetId: PropertyPresetId, label: string) => void
  onApplyCustom?: (preset: CustomPropertyPreset) => void
  buttonClassName: string
}

export function PropertyPresetMenu({ doc = '', onApply, onApplyCustom, buttonClassName }: PropertyPresetMenuProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const mt = useM20EditorT()
  const [open, setOpen] = useState(false)
  const [customs, setCustoms] = useState<CustomPropertyPreset[]>(loadCustomYamlPresets)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newIcon, setNewIcon] = useState<string | undefined>('lucide:layers')
  const [iconOpen, setIconOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number }>({ top: 120, left: 24 })
  const wrapRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const iconBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    const sync = () => {
      const r = triggerRef.current?.getBoundingClientRect()
      if (!r || (r.width === 0 && r.height === 0)) return
      const width = 224
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
      const top = Math.min(r.bottom + 6, Math.max(8, window.innerHeight - 280))
      setMenuPos({ top, left })
    }
    sync()
    window.addEventListener('resize', sync)
    window.addEventListener('scroll', sync, true)
    return () => {
      window.removeEventListener('resize', sync)
      window.removeEventListener('scroll', sync, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest?.('[data-testid="yaml-preset-icon-picker-popover"]')) return
      if (!wrapRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setIconOpen(false)
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (iconOpen) setIconOpen(false)
        else setOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [iconOpen, open])

  const currentProps = parseFrontmatter(doc).properties.filter((p) => !p.hidden)

  const handleSaveCustom = () => {
    const label = newName.trim()
    if (!label || currentProps.length === 0) return
    const item: CustomPropertyPreset = {
      id: `custom-${Date.now()}`,
      label,
      icon: newIcon,
      fields: currentProps.map((p) => ({
        key: p.key,
        type: p.type,
        value: p.value,
      })),
    }
    const next = [item, ...customs]
    setCustoms(next)
    saveCustomYamlPresets(next)
    setNewName('')
    setNewIcon('lucide:layers')
    setCreating(false)
  }

  const handleDeleteCustom = (id: string) => {
    const next = customs.filter((c) => c.id !== id)
    setCustoms(next)
    saveCustomYamlPresets(next)
  }

  const menuNode = open ? (
    <div
      ref={menuRef}
      role="menu"
      data-testid="doc-properties-templates-menu"
      aria-label={mt('props.templatesTitle')}
      style={{ top: menuPos.top, left: menuPos.left, width: 224 }}
      className="weft-glass-float fixed z-[var(--z-popover)] rounded-[10px] border border-[var(--line-strong)] p-1.5 shadow-[var(--shadow-float)]"
    >
      <div className="mb-1 flex items-center justify-between px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink-3)]">
        <span>{mt('props.templatesTitle')}</span>
        {onApplyCustom && currentProps.length > 0 && (
          <button
            type="button"
            data-testid="doc-properties-save-template-btn"
            onClick={() => setCreating((v) => !v)}
            className="inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)] cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
            <span>{isZh ? '存为模板' : 'Save'}</span>
          </button>
        )}
      </div>

      {creating && (
        <div className="mb-1.5 space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5">
          <div className="flex items-center gap-1">
            <button
              ref={iconBtnRef}
              type="button"
              data-testid="yaml-preset-icon-trigger"
              onClick={() => setIconOpen((v) => !v)}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--signal)] cursor-pointer"
            >
              <WeftIconDisplay icon={newIcon} iconClassName="h-3.5 w-3.5" />
            </button>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={isZh ? '模板名称…' : 'Template name…'}
              className="weft-bare-input h-6 min-w-0 flex-1 rounded-[5px] border border-[var(--line)] bg-[var(--bg-canvas)] px-1.5 text-[11px] text-[var(--ink)]"
            />
          </div>
          <IconPickerPopover
            open={iconOpen}
            anchorRef={iconBtnRef}
            value={newIcon}
            onChange={setNewIcon}
            onClose={() => setIconOpen(false)}
            testId="yaml-preset-icon-picker-popover"
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveCustom}
              className="rounded-full bg-[var(--accent)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-fg)] cursor-pointer"
            >
              {isZh ? '保存' : 'Save'}
            </button>
          </div>
        </div>
      )}

      {customs.length > 0 && onApplyCustom && (
        <div className="mb-1 border-b border-[var(--line)] pb-1">
          {customs.map((c) => (
            <div key={c.id} className="flex items-center gap-1 rounded-[7px] hover:bg-[var(--bg-hover)]">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  onApplyCustom(c)
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1 text-left text-[11px] text-[var(--ink)] cursor-pointer"
              >
                <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--signal)]">
                  <WeftIconDisplay icon={c.icon} iconClassName="h-3.5 w-3.5" />
                </span>
                <span className="truncate">{c.label}</span>
              </button>
              <button
                type="button"
                aria-label={isZh ? '删除模板' : 'Delete template'}
                onClick={() => handleDeleteCustom(c.id)}
                className="mr-1 rounded p-0.5 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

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
            className="flex w-full items-center gap-1.5 rounded-[7px] px-2 py-1.5 text-left text-[11px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
          >
            <span className="flex h-4 w-4 shrink-0 items-center justify-center text-[var(--ink-3)]">
              <WeftIconDisplay icon={PRESETS[id].icon} iconClassName="h-3.5 w-3.5" />
            </span>
            <span className="flex-1 truncate">{label}</span>
          </button>
        )
      })}
    </div>
  ) : null

  return (
    <div ref={wrapRef} className="relative inline-flex">
      <button
        ref={triggerRef}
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
      {menuNode && (typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode)}
    </div>
  )
}
