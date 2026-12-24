import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BookMarked, Plus, SmilePlus, Trash2 } from 'lucide-react'
import { IconPickerPopover, WeftIconDisplay } from '../../components/icons/IconPicker'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'
import { PlaybookPromptSection } from './PlaybookPromptSection'

export interface PromptTemplateItem {
  id: string
  title: string
  body: string
  icon?: string
  builtin?: boolean
}

const CUSTOM_PROMPTS_KEY = 'weft-ai-custom-prompts'

function loadCustomPrompts(): PromptTemplateItem[] {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(CUSTOM_PROMPTS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (x): x is PromptTemplateItem =>
        Boolean(x) && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.body === 'string',
    )
  } catch {
    return []
  }
}

function saveCustomPrompts(items: PromptTemplateItem[]): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CUSTOM_PROMPTS_KEY, JSON.stringify(items))
    }
  } catch {
    // Ignore storage errors.
  }
}

export function AgentPromptLibrary({
  currentInput,
  onInsert,
  placement = 'top',
  disabled = false,
}: {
  currentInput: string
  onInsert: (text: string) => void
  placement?: 'top' | 'bottom'
  disabled?: boolean
}) {
  const { locale } = useI18n()
  const t = useM20ShellAiT()
  const [open, setOpen] = useState(false)
  const [customs, setCustoms] = useState<PromptTemplateItem[]>(loadCustomPrompts)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [icon, setIcon] = useState<string | undefined>('lucide:sparkles')
  const [iconOpen, setIconOpen] = useState(false)
  const [popPos, setPopPos] = useState<{ left: number; top?: number; bottom?: number }>({ left: 16, bottom: 72 })
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const iconBtnRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open || typeof window === 'undefined') return
    const syncPos = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        setPopPos({ left: 16, bottom: 72 })
        return
      }
      const vw = window.innerWidth || 1280
      const vh = window.innerHeight || 800
      const width = Math.min(300, Math.max(240, vw - 16))
      const left = Math.max(8, Math.min(rect.right - width, vw - width - 8))
      if (placement === 'top' && rect.top >= 240) {
        setPopPos({ left, bottom: Math.max(8, vh - rect.top + 8) })
      } else {
        setPopPos({ left, top: Math.min(rect.bottom + 8, Math.max(8, vh - 320)) })
      }
    }
    syncPos()
    window.addEventListener('resize', syncPos)
    window.addEventListener('scroll', syncPos, true)
    return () => {
      window.removeEventListener('resize', syncPos)
      window.removeEventListener('scroll', syncPos, true)
    }
  }, [open, placement])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement
      if (target.closest?.('[data-testid="prompt-icon-picker-popover"],[role="listbox"]')) return
      if (!rootRef.current?.contains(target) && !popRef.current?.contains(target)) {
        setIconOpen(false)
        setOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[role=listbox]')) {
        if (iconOpen) setIconOpen(false)
        else {setOpen(false); triggerRef.current?.focus()}
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [iconOpen, open])

  const builtins: PromptTemplateItem[] = [
    {
      id: 'builtin-arch',
      title: t('promptTplArch'),
      icon: 'lucide:compass',
      body:
        locale === 'zh-CN'
          ? '请从模块边界、状态流与可维护性三个维度评审以下设计，并给出具体的改进建议：'
          : 'Review this design across module boundaries, state flow, and maintainability, and list concrete improvements:',
      builtin: true,
    },
    {
      id: 'builtin-distill',
      title: t('promptTplDistill'),
      icon: 'lucide:file-text',
      body:
        locale === 'zh-CN'
          ? '请提炼以下内容的核心结论（3 条以内）、关键证据与可执行下一步：'
          : 'Distill the core takeaways (max 3 bullets), key evidence, and next actions from:',
      builtin: true,
    },
    {
      id: 'builtin-bilingual',
      title: t('promptTplBilingual'),
      icon: 'lucide:globe',
      body:
        locale === 'zh-CN'
          ? '请将以下文案润色为地道的中英双语版本，保持克制、准确且信息密度一致：'
          : 'Polish the following copy into crisp, idiomatic zh-CN and English versions with matching tone:',
      builtin: true,
    },
    {
      id: 'builtin-svg',
      title: t('promptTplSvg'),
      icon: 'lucide:shapes',
      body:
        locale === 'zh-CN'
          ? '请用简洁的 ```svg``` 代码块绘制清晰的架构/流程示意图，使用语义化标签与高对比配色：'
          : 'Generate a clean ```svg``` diagram illustrating the architecture or flow with clear labels:',
      builtin: true,
    },
    {
      id: 'builtin-datacard',
      title: t('promptTplDataCard'),
      icon: 'lucide:bar-chart-3',
      body:
        locale === 'zh-CN'
          ? '请将以下信息整理为结构化的 ```weft-ui``` 数据卡片，突出核心指标与状态：'
          : 'Structure the following data into a concise ```weft-ui``` metric card highlighting key figures:',
      builtin: true,
    },
    {
      id: 'builtin-mdx-ui',
      title: locale === 'zh-CN' ? 'MDX 智能交互 UI' : 'MDX Intelligent UI',
      icon: 'lucide:sparkles',
      body:
        locale === 'zh-CN'
          ? '请使用可流式渲染的声明式 MDX 智能 UI 组件（支持 <MetricGrid>、<SelectList>、<Checklist>、<BarChart>、<Timeline>、<Callout>）清晰呈现以下分析：'
          : 'Present the following analysis using streaming declarative MDX Intelligent UI components (<MetricGrid>, <SelectList>, <Checklist>, <BarChart>, <Timeline>, <Callout>):',
      builtin: true,
    },
  ]

  const handleSaveCustom = () => {
    const cleanTitle = title.trim()
    const cleanBody = body.trim()
    if (!cleanTitle || !cleanBody) return
    const next: PromptTemplateItem[] = [
      { id: `custom-${Date.now()}`, title: cleanTitle, body: cleanBody, icon },
      ...customs,
    ]
    setCustoms(next)
    saveCustomPrompts(next)
    setTitle('')
    setBody('')
    setIcon('lucide:sparkles')
    setIconOpen(false)
    setAdding(false)
  }

  const handleDeleteCustom = (id: string) => {
    const next = customs.filter((c) => c.id !== id)
    setCustoms(next)
    saveCustomPrompts(next)
  }

  const popNode = open ? (
    <div
      ref={popRef}
      data-testid="prompt-library-popover"
      data-popover-open="true"
      role="dialog"
      aria-label={t('promptLibTitle')}
      style={{ left: popPos.left, top: popPos.top, bottom: popPos.bottom, width: 300, maxHeight: `calc(100dvh - ${(popPos.top ?? popPos.bottom ?? 0)+8}px)` }}
      className="fixed overflow-y-auto [&_button]:min-h-11 [&_button]:min-w-11 z-[var(--z-popover)] rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-[var(--shadow-float)]"
    >
      <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
        <span className="font-semibold text-[var(--ink)]">{t('promptLibTitle')}</span>
        <button
          type="button"
          data-testid="prompt-library-new-btn"
          onClick={() => {
            setAdding((v) => !v)
            if (!body && currentInput.trim()) setBody(currentInput.trim())
          }}
          className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[10px] font-medium text-[var(--signal)] hover:bg-[var(--bg-hover)] cursor-pointer"
        >
          <Plus className="h-3 w-3" />
          <span>{t('promptSaveCurrent')}</span>
        </button>
      </div>

      {adding && (
        <div className="mb-2 space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--bg-well)] p-2">
          <div className="flex items-center gap-1.5">
            <button
              ref={iconBtnRef}
              type="button"
              data-testid="prompt-custom-icon-trigger"
              aria-label={locale === 'zh-CN' ? '选择模板图标' : 'Choose template icon'}
              onClick={() => setIconOpen((v) => !v)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--signal)] hover:border-[var(--line-strong)] cursor-pointer"
            >
              <WeftIconDisplay
                icon={icon}
                fallback={<SmilePlus className="h-3.5 w-3.5 text-[var(--ink-3)]" />}
                iconClassName="h-3.5 w-3.5"
              />
            </button>
            <input
              type="text"
              data-testid="prompt-custom-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label={t('promptTitlePlaceholder')} placeholder={t('promptTitlePlaceholder')}
              className="weft-bare-input h-7 min-w-0 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)]"
            />
          </div>
          <IconPickerPopover
            open={iconOpen}
            anchorRef={iconBtnRef}
            value={icon}
            onChange={setIcon}
            onClose={() => setIconOpen(false)}
            testId="prompt-icon-picker-popover"
          />
          <textarea
            rows={2}
            data-testid="prompt-custom-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            aria-label={t('promptBodyPlaceholder')} placeholder={t('promptBodyPlaceholder')}
            className="weft-bare-input w-full resize-none rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 text-[11px] text-[var(--ink)]"
          />
          <div className="flex justify-end gap-1">
            <button
              type="button"
              data-testid="prompt-custom-save"
              onClick={handleSaveCustom}
              className="rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--accent-fg)] cursor-pointer"
            >
              {t('promptAddAction')}
            </button>
          </div>
        </div>
      )}

      <div className="max-h-56 space-y-2 overflow-y-auto pr-0.5">
        <PlaybookPromptSection
          open={open}
          onSelect={(text) => {
            onInsert(text)
            setOpen(false)
          }}
        />

        {customs.length > 0 && (
          <div>
            <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
              {t('promptCustomGroup')}
            </div>
            <div className="space-y-1">
              {customs.map((item) => (
                <div
                  key={item.id}
                  data-testid={`prompt-item-${item.id}`}
                  className="flex items-center gap-1.5 rounded-[8px] px-2 py-1 hover:bg-[var(--bg-hover)]"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--signal)]">
                    <WeftIconDisplay
                      icon={item.icon}
                      fallback={<BookMarked className="h-3 w-3 text-[var(--ink-3)]" />}
                      iconClassName="h-3.5 w-3.5"
                    />
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onInsert(item.body)
                      setOpen(false)
                    }}
                    className="min-w-0 flex-1 text-left cursor-pointer"
                  >
                    <div className="truncate font-medium text-[var(--ink)]">{item.title}</div>
                    <div className="truncate text-[10px] text-[var(--ink-3)]">{item.body}</div>
                  </button>
                  <button
                    type="button"
                    aria-label={t('promptDeleteAction')}
                    onClick={() => handleDeleteCustom(item.id)}
                    className="shrink-0 rounded p-1 text-[var(--ink-3)] hover:text-[var(--danger)] cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-1 px-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-3)]">
            {t('promptBuiltinGroup')}
          </div>
          <div className="space-y-1">
            {builtins.map((item) => (
              <button
                key={item.id}
                type="button"
                data-testid={`prompt-item-${item.id}`}
                onClick={() => {
                  onInsert(item.body)
                  setOpen(false)
                }}
                className="flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] text-[var(--ink-2)]">
                  <WeftIconDisplay icon={item.icon} iconClassName="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-[var(--ink)]">{item.title}</span>
                  <span className="block truncate text-[10px] text-[var(--ink-3)]">{item.body}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  ) : null

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label={t('promptLibTitle')} side="top">
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          data-testid="prompt-library-btn"
          aria-label={t('promptLibTitle')}
          aria-expanded={open}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setOpen((v) => !v)}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
        >
          <BookMarked className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      {popNode && (typeof document !== 'undefined' ? createPortal(popNode, document.body) : popNode)}
    </div>
  )
}
