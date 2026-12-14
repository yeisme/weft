import { createElement, useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import {
  AtSign,
  BarChart3,
  BookOpen,
  Bookmark,
  Camera,
  CheckSquare,
  Code2,
  Compass,
  Cpu,
  FileText,
  Film,
  FolderKanban,
  Globe,
  Hash,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Lightbulb,
  Mic,
  Music,
  Palette,
  Rocket,
  Shapes,
  Sigma,
  Sparkles,
  Tag,
  Terminal,
  Wand2,
  Workflow,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useI18n } from '../../i18n'

export const LUCIDE_ICON_REGISTRY: ReadonlyArray<{ key: string; label: string; icon: LucideIcon }> = [
  { key: 'sparkles', label: 'Sparkles', icon: Sparkles },
  { key: 'file-text', label: 'Document', icon: FileText },
  { key: 'compass', label: 'Compass', icon: Compass },
  { key: 'music', label: 'Audio', icon: Music },
  { key: 'film', label: 'Video', icon: Film },
  { key: 'image', label: 'Image', icon: ImageIcon },
  { key: 'code-2', label: 'Code', icon: Code2 },
  { key: 'terminal', label: 'Terminal', icon: Terminal },
  { key: 'shapes', label: 'Diagram', icon: Shapes },
  { key: 'workflow', label: 'Flow', icon: Workflow },
  { key: 'sigma', label: 'Math', icon: Sigma },
  { key: 'bar-chart-3', label: 'Chart', icon: BarChart3 },
  { key: 'book-open', label: 'Book', icon: BookOpen },
  { key: 'layers', label: 'Layers', icon: Layers },
  { key: 'layout-grid', label: 'Grid', icon: LayoutGrid },
  { key: 'folder-kanban', label: 'Board', icon: FolderKanban },
  { key: 'check-square', label: 'Checklist', icon: CheckSquare },
  { key: 'tag', label: 'Tag', icon: Tag },
  { key: 'bookmark', label: 'Bookmark', icon: Bookmark },
  { key: 'globe', label: 'Web', icon: Globe },
  { key: 'wand-2', label: 'Wand', icon: Wand2 },
  { key: 'mic', label: 'Voice', icon: Mic },
  { key: 'palette', label: 'Palette', icon: Palette },
  { key: 'lightbulb', label: 'Idea', icon: Lightbulb },
  { key: 'rocket', label: 'Launch', icon: Rocket },
  { key: 'camera', label: 'Camera', icon: Camera },
  { key: 'cpu', label: 'Engine', icon: Cpu },
]

export const AT_ENTITY_ICONS: ReadonlyArray<{ key: string; labelZh: string; labelEn: string; icon: LucideIcon }> = [
  { key: '@:asset', labelZh: '@ 素材', labelEn: '@ Asset', icon: Layers },
  { key: '@:audio', labelZh: '@ 音频', labelEn: '@ Audio', icon: Music },
  { key: '@:video', labelZh: '@ 视频', labelEn: '@ Video', icon: Film },
  { key: '@:image', labelZh: '@ 图像', labelEn: '@ Image', icon: ImageIcon },
  { key: '@:code', labelZh: '@ 代码', labelEn: '@ Code', icon: Code2 },
  { key: '@:task', labelZh: '@ 任务', labelEn: '@ Task', icon: CheckSquare },
  { key: '@:topic', labelZh: '@ 话题', labelEn: '@ Topic', icon: FolderKanban },
  { key: '@:tag', labelZh: '@ 标签', labelEn: '@ Tag', icon: Hash },
]

export const EMOJI_PRESETS: readonly string[] = [
  '🎛', '📐', '✍️', '🗂', '🎨', '🧭', '📜', '🪶', '✨', '📚',
  '🎧', '🎬', '🧩', '🧪', '⚡', '🌱', '🔖', '🛠', '💡', '📊',
]

const LUCIDE_MAP = new Map<string, LucideIcon>(LUCIDE_ICON_REGISTRY.map((i) => [i.key, i.icon]))
const AT_MAP = new Map<string, LucideIcon>(AT_ENTITY_ICONS.map((i) => [i.key, i.icon]))

export function WeftIconDisplay({
  icon,
  fallback,
  iconClassName = 'h-3.5 w-3.5',
  emojiClassName = 'text-[14px] leading-none',
}: {
  icon?: string
  fallback?: ReactNode
  iconClassName?: string
  emojiClassName?: string
}) {
  const clean = icon?.trim()
  if (!clean) return <>{fallback ?? null}</>
  if (clean.startsWith('lucide:')) {
    const iconComp = LUCIDE_MAP.get(clean.slice('lucide:'.length))
    if (iconComp) return createElement(iconComp, { 'aria-hidden': true, className: iconClassName })
  }
  if (clean.startsWith('@:')) {
    const iconComp = AT_MAP.get(clean) ?? AtSign
    return createElement(iconComp, { 'aria-hidden': true, className: iconClassName })
  }
  return (
    <span aria-hidden="true" className={emojiClassName}>
      {clean}
    </span>
  )
}

interface IconPickerPopoverProps {
  open: boolean
  anchorRef: RefObject<HTMLElement | null>
  value?: string
  onChange: (nextIcon: string | undefined) => void
  onClose: () => void
  allowClear?: boolean
  testId?: string
}

export function IconPickerPopover({
  open,
  anchorRef,
  value,
  onChange,
  onClose,
  allowClear = true,
  testId = 'weft-icon-picker-popover',
}: IconPickerPopoverProps) {
  const { locale } = useI18n()
  const isZh = locale === 'zh-CN'
  const popRef = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState<'lucide' | 'emoji' | 'at'>('lucide')
  const [customText, setCustomText] = useState('')
  const [pos, setPos] = useState({ top: 120, left: 24 })

  useEffect(() => {
    const anchorEl = anchorRef.current
    if (!open || !anchorEl || typeof window === 'undefined') return
    const update = () => {
      const r = anchorEl.getBoundingClientRect()
      const width = 264
      const estHeight = 256
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
      const top =
        r.bottom + 6 + estHeight <= window.innerHeight - 8
          ? r.bottom + 6
          : Math.max(8, r.top - estHeight - 6)
      setPos({ top, left })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [anchorRef, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!popRef.current?.contains(target) && !anchorRef.current?.contains(target)) onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [anchorRef, onClose, open])

  if (!open) return null

  const panel = (
    <div
      ref={popRef}
      role="dialog"
      data-testid={testId}
      data-popover-open="true"
      aria-label={isZh ? '选择图标' : 'Choose icon'}
      style={{ top: pos.top, left: pos.left, width: 264 }}
      onMouseDown={(e) => e.stopPropagation()}
      className="fixed z-[var(--z-nested-popover)] rounded-[12px] border border-[var(--line-strong)] bg-[var(--bg-surface)] p-2.5 text-xs shadow-[var(--shadow-float)]"
    >
      <div className="mb-2 flex items-center justify-between gap-1 border-b border-[var(--line)] pb-1.5">
        <div className="inline-flex rounded-[7px] bg-[var(--bg-well)] p-0.5 text-[10.5px]">
          {(
            [
              ['lucide', isZh ? '矢量图标' : 'Icons'],
              ['emoji', 'Emoji'],
              ['at', isZh ? '@ 实体' : '@ Entity'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-[5px] px-2 py-0.5 font-medium transition-colors cursor-pointer ${
                tab === id
                  ? 'bg-[var(--bg-surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {allowClear && value && (
          <button
            type="button"
            data-testid="icon-picker-clear"
            title={isZh ? '清除图标' : 'Clear icon'}
            onClick={() => {
              onChange(undefined)
              onClose()
            }}
            className="inline-flex h-5 w-5 items-center justify-center rounded-[5px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] cursor-pointer"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {tab === 'lucide' && (
        <div className="grid max-h-44 grid-cols-6 gap-1 overflow-y-auto">
          {LUCIDE_ICON_REGISTRY.map(({ key, label, icon: Icon }) => {
            const val = `lucide:${key}`
            const active = value === val
            return (
              <button
                key={key}
                type="button"
                title={label}
                aria-label={label}
                data-testid={`icon-pick-${key}`}
                onClick={() => {
                  onChange(val)
                  onClose()
                }}
                className={`flex h-8 items-center justify-center rounded-[7px] border transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                    : 'border-transparent text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            )
          })}
        </div>
      )}

      {tab === 'emoji' && (
        <div className="space-y-2">
          <div className="grid grid-cols-5 gap-1">
            {EMOJI_PRESETS.map((em) => (
              <button
                key={em}
                type="button"
                data-testid={`icon-pick-emoji-${em}`}
                onClick={() => {
                  onChange(em)
                  onClose()
                }}
                className={`flex h-8 items-center justify-center rounded-[7px] border text-[16px] transition-colors cursor-pointer ${
                  value === em
                    ? 'border-[var(--signal-border)] bg-[var(--signal-bg)]'
                    : 'border-transparent hover:bg-[var(--bg-hover)]'
                }`}
              >
                {em}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            <input
              type="text"
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              placeholder={isZh ? '输入自定义 Emoji / 符号…' : 'Custom emoji or symbol…'}
              className="weft-bare-input h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-canvas)] px-2 text-[11px] text-[var(--ink)]"
            />
            <button
              type="button"
              onClick={() => {
                const next = Array.from(customText.trim()).slice(0, 2).join('')
                if (!next) return
                onChange(next)
                setCustomText('')
                onClose()
              }}
              className="h-7 shrink-0 rounded-[6px] bg-[var(--accent)] px-2 text-[10.5px] font-medium text-[var(--accent-fg)] cursor-pointer"
            >
              {isZh ? '应用' : 'Apply'}
            </button>
          </div>
        </div>
      )}

      {tab === 'at' && (
        <div className="grid grid-cols-2 gap-1">
          {AT_ENTITY_ICONS.map(({ key, labelZh, labelEn, icon: Icon }) => {
            const active = value === key
            return (
              <button
                key={key}
                type="button"
                data-testid={`icon-pick-${key}`}
                onClick={() => {
                  onChange(key)
                  onClose()
                }}
                className={`flex items-center gap-2 rounded-[8px] border px-2 py-1.5 text-left text-[11px] transition-colors cursor-pointer ${
                  active
                    ? 'border-[var(--signal-border)] bg-[var(--signal-bg)] text-[var(--signal)]'
                    : 'border-[var(--line)] bg-[var(--bg-canvas)] text-[var(--ink-2)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-medium">{isZh ? labelZh : labelEn}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(panel, document.body) : panel
}
