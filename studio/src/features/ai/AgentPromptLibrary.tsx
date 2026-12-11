import { useEffect, useRef, useState } from 'react'
import { BookMarked, Plus, Trash2 } from 'lucide-react'
import { Tooltip } from '../../components/ui/Tooltip'
import { useI18n } from '../../i18n'
import { useM20ShellAiT } from '../../i18n/m20ShellAiCopy'

export interface PromptTemplateItem {
  id: string
  title: string
  body: string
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
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const builtins: PromptTemplateItem[] = [
    {
      id: 'builtin-arch',
      title: t('promptTplArch'),
      body:
        locale === 'zh-CN'
          ? '请从模块边界、状态流与可维护性三个维度评审以下设计，并给出具体的改进建议：'
          : 'Review this design across module boundaries, state flow, and maintainability, and list concrete improvements:',
      builtin: true,
    },
    {
      id: 'builtin-distill',
      title: t('promptTplDistill'),
      body:
        locale === 'zh-CN'
          ? '请提炼以下内容的核心结论（3 条以内）、关键证据与可执行下一步：'
          : 'Distill the core takeaways (max 3 bullets), key evidence, and next actions from:',
      builtin: true,
    },
    {
      id: 'builtin-bilingual',
      title: t('promptTplBilingual'),
      body:
        locale === 'zh-CN'
          ? '请将以下文案润色为地道的中英双语版本，保持克制、准确且信息密度一致：'
          : 'Polish the following copy into crisp, idiomatic zh-CN and English versions with matching tone:',
      builtin: true,
    },
    {
      id: 'builtin-svg',
      title: t('promptTplSvg'),
      body:
        locale === 'zh-CN'
          ? '请用简洁的 ```svg``` 代码块绘制清晰的架构/流程示意图，使用语义化标签与高对比配色：'
          : 'Generate a clean ```svg``` diagram illustrating the architecture or flow with clear labels:',
      builtin: true,
    },
    {
      id: 'builtin-datacard',
      title: t('promptTplDataCard'),
      body:
        locale === 'zh-CN'
          ? '请将以下信息整理为结构化的 ```weft-ui``` 数据卡片，突出核心指标与状态：'
          : 'Structure the following data into a concise ```weft-ui``` metric card highlighting key figures:',
      builtin: true,
    },
  ]

  const handleSaveCustom = () => {
    const cleanTitle = title.trim()
    const cleanBody = body.trim()
    if (!cleanTitle || !cleanBody) return
    const next: PromptTemplateItem[] = [
      { id: `custom-${Date.now()}`, title: cleanTitle, body: cleanBody },
      ...customs,
    ]
    setCustoms(next)
    saveCustomPrompts(next)
    setTitle('')
    setBody('')
    setAdding(false)
  }

  const handleDeleteCustom = (id: string) => {
    const next = customs.filter((c) => c.id !== id)
    setCustoms(next)
    saveCustomPrompts(next)
  }

  const posClass = placement === 'top' ? 'bottom-full left-0 mb-2' : 'top-full left-0 mt-2'

  return (
    <div ref={rootRef} className="relative">
      <Tooltip label={t('promptLibTitle')} side="top">
        <button
          type="button"
          disabled={disabled}
          data-testid="prompt-library-btn"
          aria-label={t('promptLibTitle')}
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:opacity-40 cursor-pointer"
        >
          <BookMarked className="h-3.5 w-3.5" />
        </button>
      </Tooltip>

      {open && (
        <div
          data-testid="prompt-library-popover"
          role="dialog"
          aria-label={t('promptLibTitle')}
          className={`absolute ${posClass} z-[85] w-72 rounded-[var(--radius-card)] border border-[var(--line-strong)] bg-[var(--bg-elevated)] p-2.5 text-xs shadow-[var(--shadow-float)]`}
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
              <input
                type="text"
                data-testid="prompt-custom-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t('promptTitlePlaceholder')}
                className="h-7 w-full rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] px-2 text-[11px] text-[var(--ink)] focus:outline-none"
              />
              <textarea
                rows={2}
                data-testid="prompt-custom-body"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder={t('promptBodyPlaceholder')}
                className="w-full resize-none rounded-[6px] border border-[var(--line)] bg-[var(--bg-surface)] p-1.5 text-[11px] text-[var(--ink)] focus:outline-none"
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
                      className="flex items-center gap-1 rounded-[8px] px-2 py-1 hover:bg-[var(--bg-hover)]"
                    >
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
                    className="block w-full rounded-[8px] px-2 py-1.5 text-left hover:bg-[var(--bg-hover)] cursor-pointer"
                  >
                    <div className="truncate font-medium text-[var(--ink)]">{item.title}</div>
                    <div className="truncate text-[10px] text-[var(--ink-3)]">{item.body}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
