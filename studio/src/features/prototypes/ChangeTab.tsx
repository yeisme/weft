import { useState } from 'react'
import {
  ArrowUpToLine, ChevronRight, CreditCard, FormInput, GitBranch, GitCommitHorizontal, Hash, HelpCircle, ListChecks, LoaderCircle, MessageSquareText, PanelTop, RectangleHorizontal, Table2, type LucideIcon,
} from 'lucide-react'
import { formatShortcutCombo, usePlatformInfo } from '../../app/platform'
import type { PrototypeScreenDTO } from '../../api/endpoints/prototypes'
import { Button } from '../../components/ui/Button'
import { useI18nStore } from '../../i18n'
import { useProtoPlaybookT } from '../../i18n/protoPlaybookCopy'
import { VERSION_RANGES, type VersionRange } from './useScreenActions'

export interface PrototypeEngineInfo {
  isLive: boolean
  label: string
}

interface Ready {
  id: string
  Icon?: LucideIcon
  zh: string
  en: string
  ask: readonly [string, string]
}

/** Parts that are ready to be put in. The words after them are what the engine is asked for, and it knows them without a model. */
const BLOCKS: readonly Ready[] = [
  { id: 'navbar', Icon: PanelTop, zh: '导航栏', en: 'Navigation', ask: ['插入顶部导航栏', 'Insert top navigation bar'] },
  { id: 'hero', Icon: RectangleHorizontal, zh: '横幅', en: 'Banner', ask: ['插入首屏横幅', 'Insert a hero banner'] },
  { id: 'kpi', Icon: Hash, zh: '几个数字', en: 'Numbers', ask: ['插入核心指标 KPI 区', 'Insert KPI metrics grid'] },
  { id: 'pricing', Icon: CreditCard, zh: '价格', en: 'Prices', ask: ['插入三档定价方案对比', 'Insert 3-tier pricing comparison'] },
  { id: 'form', Icon: FormInput, zh: '表单', en: 'Form', ask: ['插入可校验交互表单', 'Insert interactive validated form'] },
  { id: 'table', Icon: Table2, zh: '表格', en: 'Table', ask: ['插入可筛选数据表格', 'Insert searchable data table'] },
  { id: 'timeline', Icon: GitCommitHorizontal, zh: '时间线', en: 'Timeline', ask: ['插入阶段推进时间线', 'Insert interactive step timeline'] },
  { id: 'faq', Icon: HelpCircle, zh: '常见问题', en: 'Questions', ask: ['插入 FAQ 常见问题折叠区', 'Insert expandable FAQ accordion'] },
]
const FEELS: readonly Ready[] = [
  { id: 'dark', zh: '深色', en: 'Dark', ask: ['换成深色', 'Switch to a dark surface'] },
  { id: 'light', zh: '浅色', en: 'Light', ask: ['换成浅色', 'Switch to a light surface'] },
  { id: 'compact', zh: '紧凑', en: 'Compact', ask: ['排得紧凑一点', 'Make the layout compact'] },
  { id: 'airy', zh: '宽松', en: 'Airy', ask: ['排得宽松一点', 'Make the layout spacious'] },
  { id: 'round', zh: '圆角', en: 'Round corners', ask: ['圆角大一点', 'Make the corners rounded'] },
  { id: 'sharp', zh: '直角', en: 'Sharp corners', ask: ['改成利落的直角', 'Make the corners sharp'] },
]

export interface ChangeTabProps {
  screen: PrototypeScreenDTO
  engine: PrototypeEngineInfo
  busy: boolean
  /** How many notes are waiting. */
  waiting: number
  /** What is being written. The bench keeps it, so that a look at another tab does not lose it. */
  words: string
  onWords: (words: string) => void
  /** Answers with `false` when it did not work, and then the words stay. */
  onApply: (prompt: string, withNotes: boolean) => Promise<boolean>
  onVary: (range: VersionRange) => void
  onUseVersion: () => void
  onConnect: () => void
}

/** Says what should be different, or picks something that is ready. */
export function ChangeTab({ screen, engine, busy, waiting, words, onWords, onApply, onVary, onUseVersion, onConnect }: ChangeTabProps) {
  const t = useProtoPlaybookT()
  const zh = useI18nStore((s) => s.locale) === 'zh-CN'
  const { platform } = usePlatformInfo()
  const [asked, setAsked] = useState('')
  const said = words.trim()
  const apply = async () => { if (said && !busy) { setAsked('words'); if (await onApply(said, false)) onWords('') } }
  const put = (item: Ready) => { setAsked(item.id); void onApply(item.ask[zh ? 0 : 1], false) }
  const working = (id: string) => busy && asked === id
  const isVersion = Boolean(screen.parent_screen_id)
  return (
    <>
      <div className="weft-bench-say">
        <textarea rows={3} data-testid="proto-iterate-input" aria-label={t('proto.iteratePlaceholder')} value={words} onChange={(e) => onWords(e.target.value)}
          placeholder={engine.isLive ? t('proto.iteratePlaceholder') : zh ? '想改哪里，直接说。比如：加一个表单，排得紧凑一点' : 'Say what should be different. For example: add a form, make it compact'}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void apply() } }} />
        {said && <footer><kbd>{formatShortcutCombo(['mod', 'Enter'], platform)}</kbd><Button data-testid="proto-apply-edit-btn" loading={working('words')} disabled={busy} onClick={() => void apply()}>{t('proto.applyEdit')}</Button></footer>}
      </div>
      {waiting > 0 && (
        <button type="button" className="weft-more" data-testid="proto-resolve-pins-btn" disabled={busy} onClick={() => { setAsked('notes'); void onApply(said || (zh ? '按批注修改' : 'Resolve queued element pins'), true) }}>
          {working('notes') ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : <ListChecks size={16} />}{t('proto.applyQueuedPins', { count: waiting })}<ChevronRight size={14} />
        </button>
      )}

      <h3>{zh ? '加一块' : 'Put in'}</h3>
      <div className="weft-bench-blocks" data-testid="proto-block-kit">
        {BLOCKS.map((item) => (
          <button key={item.id} type="button" data-testid={`proto-block-${item.id}`} disabled={busy} onClick={() => put(item)}>
            {working(item.id) ? <LoaderCircle size={16} className="motion-safe:animate-spin" /> : item.Icon && <item.Icon size={16} strokeWidth={1.8} />}{zh ? item.zh : item.en}
          </button>
        ))}
      </div>

      <h3>{zh ? '换个感觉' : 'Another feel'}</h3>
      <p className="weft-words">
        {FEELS.map((item) => <button key={item.id} type="button" data-testid={`proto-block-${item.id}`} disabled={busy} aria-busy={working(item.id) || undefined} onClick={() => put(item)}>{zh ? item.zh : item.en}</button>)}
      </p>

      <h3>{isVersion ? (zh ? '这是另一版' : 'This is another version') : zh ? '做几版来比' : 'Compare versions'}</h3>
      <p className="weft-bench-fine">{isVersion
        ? (zh ? '用它的话，原来那个界面会变成这样，之前的样子留在版本里。' : 'If you use it, the screen it was made of becomes this. How it was stays in its versions.')
        : zh ? '会多出两版，现在这个不动。' : 'You get two more. This one stays as it is.'}</p>
      <div className="weft-bench-blocks" data-one="">
        {isVersion ? <button type="button" data-testid="proto-use-version" disabled={busy} onClick={onUseVersion}><ArrowUpToLine size={16} strokeWidth={1.8} />{zh ? '用这一版' : 'Use this version'}</button>
          : engine.isLive ? VERSION_RANGES.map(({ id, Icon, zh: name, en }) => <button key={id} type="button" data-testid={`proto-variant-btn-${id}`} disabled={busy} onClick={() => onVary(id)}><Icon size={16} strokeWidth={1.8} />{zh ? name : en}</button>)
          : <button type="button" data-testid="proto-variant-btn-explore" disabled={busy} onClick={() => onVary('explore')}><GitBranch size={16} strokeWidth={1.8} />{zh ? '一版紧凑，一版宽松' : 'One tighter, one airier'}</button>}
      </div>

      <p className="weft-bench-fine weft-bench-engine" data-testid="proto-engine-banner" data-live={engine.isLive || undefined}>
        <MessageSquareText size={14} strokeWidth={1.8} aria-hidden="true" />
        <span>
          {engine.isLive ? (zh ? `由 ${engine.label} 来改。` : `${engine.label} makes the changes. `) : zh ? '还没有接模型，现在只认得这一页上的说法，别的话会原样变成页面里的一块。' : 'There is no model yet. Only what stands on this panel is understood, and any other words become a block on the page. '}
          <button type="button" data-testid="proto-setup-ai-btn" onClick={onConnect}>{engine.isLive ? (zh ? '换一个' : 'Change it') : zh ? '接一个模型' : 'Connect a model'}</button>
        </span>
      </p>
    </>
  )
}
