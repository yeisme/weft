import { Info } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Checkbox } from '../ui/Checkbox'
import { CustomSelect } from '../ui/CustomSelect'
import { UI_TONE_VAR, type UiSpec } from './generativeUiSpec'
import { checkedKey, optionKeys } from './uiDocument'
import { useUiChoice } from './uiChoiceContext'

type Spec<K extends UiSpec['kind']> = Extract<UiSpec, { kind: K }>

export function UiChecklist({ spec }: { spec: Spec<'checklist'> }) {
  const [choice, change] = useUiChoice()
  const checked = choice?.kind === 'checklist' ? choice.checked : {}
  const items = spec.items.map((item, i) => {
    const key = checkedKey(spec.items, i)
    return { ...item, key, done: checked[key] ?? item.checked }
  })
  return (
    <div data-testid="weft-ui-checklist">
      <div className="flex items-baseline justify-between gap-2">
        <div className="ui-result-title">{spec.title}</div>
        <span className="at-folio">{items.filter(item => item.done).length}/{items.length}</span>
      </div>
      <div role="list" className="ui-result-list">
        {items.map(item => (
          <div key={item.key} role="listitem">
            <Checkbox
              className="w-full py-2"
              checked={item.done}
              label={<span className={item.done ? 'line-through' : 'text-[var(--ink)]'}>{item.label}</span>}
              description={item.note}
              onCheckedChange={done => change({ kind: 'checklist', checked: { ...checked, [item.key]: done } })}
            />
          </div>
        ))}
      </div>
    </div>
  )
}

export function UiSelectList({ spec }: { spec: Spec<'select-list'> }) {
  const { locale } = useI18n()
  const [choice, change] = useUiChoice()
  const keys = optionKeys(spec.options)
  const chosen = choice?.kind === 'select-list' ? keys.indexOf(choice.optionKey) : -1
  const index = chosen >= 0 ? chosen : Math.max(0, spec.options.findIndex(o => o.selected))
  const active = spec.options[index]
  return (
    <div data-testid="weft-ui-select-list">
      {spec.title && <div className="ui-result-title">{spec.title}</div>}
      {spec.description && <div className="ui-result-detail">{spec.description}</div>}
      <CustomSelect
        dataTestId="weft-ui-select-trigger"
        menuTestId="weft-ui-select-menu"
        ariaLabel={spec.title || spec.placeholder || (locale === 'zh-CN' ? '选择一项' : 'Choose an option')}
        className="w-full"
        options={spec.options.map((o, i) => ({ ...o, value: keys[i] }))}
        value={keys[index] ?? ''}
        placeholder={spec.placeholder}
        onChange={optionKey => change({ kind: 'select-list', optionKey })}
      />
      {active?.description && <div data-testid="weft-ui-select-detail" className="ui-result-detail">{active.description}</div>}
    </div>
  )
}

export function UiCallout({ spec }: { spec: Spec<'callout'> }) {
  return (
    <div data-testid="weft-ui-callout" className="flex items-start gap-2.5">
      <Info aria-hidden="true" style={{ color: UI_TONE_VAR[spec.tone] }} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">
        {spec.title && <div className="ui-result-title">{spec.title}</div>}
        {spec.body && <div className="ui-result-detail">{spec.body}</div>}
      </div>
    </div>
  )
}
