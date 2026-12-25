import { useRef, useState } from 'react'
import { BookMarked, Plus, SmilePlus, Trash2 } from 'lucide-react'
import { IconPickerPopover, WeftIconDisplay } from '../../components/icons/IconPicker'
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

/** Texts to start from: the library's own prompts, the person's, and a few that come with Weft. */
export function AgentPromptLibrary({ currentInput, onInsert }: { currentInput: string; onInsert: (text: string) => void }) {
  const { locale } = useI18n()
  const t = useM20ShellAiT()
  const [customs, setCustoms] = useState<PromptTemplateItem[]>(loadCustomPrompts)
  const [adding, setAdding] = useState(false)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [icon, setIcon] = useState<string | undefined>('lucide:sparkles')
  const [iconOpen, setIconOpen] = useState(false)
  const iconBtnRef = useRef<HTMLButtonElement>(null)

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

  const row = (item: PromptTemplateItem) => (
    <div key={item.id} data-testid={`prompt-item-${item.id}`} className="agent-prompt-row">
      <button type="button" className="weft-menu-row" onClick={() => onInsert(item.body)}>
        <WeftIconDisplay icon={item.icon} fallback={<BookMarked size={16} />} iconClassName="h-4 w-4" />
        <span><b>{item.title}</b><em>{item.body}</em></span>
      </button>
      {!item.builtin && (
        <button type="button" className="weft-icon-btn" data-size="sm" aria-label={`${t('promptDeleteAction')}：${item.title}`} title={t('promptDeleteAction')} onClick={() => handleDeleteCustom(item.id)}>
          <Trash2 size={14} />
        </button>
      )}
    </div>
  )

  return (
    <div data-testid="prompt-library" className="agent-prompts">
      <PlaybookPromptSection open onSelect={onInsert} />
      <section>
        <h5>
          {t('promptCustomGroup')}
          <button type="button" data-testid="prompt-library-new-btn" aria-expanded={adding} className="weft-tool"
            onClick={() => { setAdding(!adding); if (!body && currentInput.trim()) setBody(currentInput.trim()) }}>
            <Plus size={14} />{t('promptSaveCurrent')}
          </button>
        </h5>
        {adding && (
          <form className="agent-prompt-form" onSubmit={(e) => { e.preventDefault(); handleSaveCustom() }}>
            <div>
              <button ref={iconBtnRef} type="button" className="weft-icon-btn" data-testid="prompt-custom-icon-trigger" aria-label={locale === 'zh-CN' ? '换个图标' : 'Choose an icon'} aria-expanded={iconOpen} onClick={() => setIconOpen(!iconOpen)}>
                <WeftIconDisplay icon={icon} fallback={<SmilePlus size={16} />} iconClassName="h-4 w-4" />
              </button>
              <input type="text" data-testid="prompt-custom-title" value={title} aria-label={t('promptTitlePlaceholder')} placeholder={t('promptTitlePlaceholder')} className="weft-field" onChange={(e) => setTitle(e.target.value)} />
            </div>
            <IconPickerPopover open={iconOpen} anchorRef={iconBtnRef} value={icon} onChange={setIcon} onClose={() => setIconOpen(false)} testId="prompt-icon-picker-popover" />
            <textarea rows={3} data-testid="prompt-custom-body" value={body} aria-label={t('promptBodyPlaceholder')} placeholder={t('promptBodyPlaceholder')} className="weft-field" onChange={(e) => setBody(e.target.value)} />
            <button type="submit" data-testid="prompt-custom-save" className="weft-chip" aria-pressed disabled={!title.trim() || !body.trim()}>{t('promptAddAction')}</button>
          </form>
        )}
        {customs.map(row)}
      </section>
      <section>
        <h5>{t('promptBuiltinGroup')}</h5>
        {builtins.map(row)}
      </section>
    </div>
  )
}
