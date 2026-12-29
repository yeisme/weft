import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { LayoutTemplate, Plus, Trash2 } from 'lucide-react'
import { useI18n } from '../../i18n'
import { useM20EditorT, type M20EditorCopyKey } from '../../i18n/m20EditorCopy'
import { IconPickerPopover, WeftIconDisplay } from '../icons/IconPicker'
import './caretMenu.css'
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
const MENU_WIDTH = 252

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
      const left = Math.max(8, Math.min(r.left, window.innerWidth - MENU_WIDTH - 8))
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

  const line = (key: string, icon: string | undefined, label: string, onPick: () => void, testId?: string) => (
    <button key={key} type="button" role="menuitem" data-testid={testId} className="weft-menu-row" onClick={() => { setOpen(false); onPick() }}>
      <span className="weft-caret-sign"><WeftIconDisplay icon={icon} iconClassName="h-[15px] w-[15px]" /></span>
      <span className="weft-caret-name">{label}</span>
    </button>
  )

  const menuNode = open ? (
    <div
      ref={menuRef}
      role="menu"
      data-testid="doc-properties-templates-menu"
      aria-label={mt('props.templatesTitle')}
      style={{ top: menuPos.top, left: menuPos.left, width: MENU_WIDTH }}
      className="weft-popover weft-caret-menu"
    >
      {onApplyCustom && customs.map((c) => (
        <div key={c.id} className="weft-preset">
          {line(c.id, c.icon, c.label, () => onApplyCustom(c))}
          <button type="button" data-size="sm" aria-label={isZh ? '删除模板' : 'Delete template'} title={isZh ? '删除模板' : 'Delete template'} onClick={() => handleDeleteCustom(c.id)} className="weft-icon-btn">
            <Trash2 size={13} />
          </button>
        </div>
      ))}
      {(Object.keys(PRESETS) as PropertyPresetId[]).map((id) => {
        const label = mt(PRESETS[id].labelKey)
        return line(id, PRESETS[id].icon, label, () => onApply(id, label), `doc-properties-preset-${id}`)
      })}

      {onApplyCustom && currentProps.length > 0 && (
        <div className="weft-caret-foot">
          {creating ? (
            <form className="weft-preset-new" onSubmit={(e) => { e.preventDefault(); handleSaveCustom() }}>
              <button ref={iconBtnRef} type="button" data-size="sm" data-testid="yaml-preset-icon-trigger" aria-label={isZh ? '换图标' : 'Change icon'} title={isZh ? '换图标' : 'Change icon'} onClick={() => setIconOpen((v) => !v)} className="weft-icon-btn">
                <WeftIconDisplay icon={newIcon} iconClassName="h-[15px] w-[15px]" />
              </button>
              <input type="text" autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} aria-label={isZh ? '模板名称' : 'Template name'} placeholder={isZh ? '给模板起个名字' : 'Name the template'} />
              <button type="submit" disabled={!newName.trim()} className="weft-tool">{isZh ? '保存' : 'Save'}</button>
              <IconPickerPopover open={iconOpen} anchorRef={iconBtnRef} value={newIcon} onChange={setNewIcon} onClose={() => setIconOpen(false)} testId="yaml-preset-icon-picker-popover" />
            </form>
          ) : (
            <button type="button" data-testid="doc-properties-save-template-btn" onClick={() => setCreating(true)} className="weft-menu-row">
              <Plus size={15} />{isZh ? '把现在的属性存成模板' : 'Save these properties as a template'}
            </button>
          )}
        </div>
      )}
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
        <LayoutTemplate size={13} />
        <span>{mt('props.templates')}</span>
      </button>
      {menuNode && (typeof document !== 'undefined' ? createPortal(menuNode, document.body) : menuNode)}
    </div>
  )
}
