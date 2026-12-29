import { useId } from 'react'
import { Check } from 'lucide-react'
import { useI18n } from '../../i18n'
import { CustomSelect } from '../ui/CustomSelect'
import '../page/page.css'
import type { UiSpec } from './generativeUiSpec'
import { checkedKey, optionKeys } from './uiDocument'
import { useUiChoice } from './uiChoiceContext'
import { UiFigure } from './UiFigures'

type Spec<K extends UiSpec['kind']> = Extract<UiSpec, { kind: K }>

export function UiChecklist({ spec }: { spec: Spec<'checklist'> }) {
  const [choice, change] = useUiChoice()
  const checked = choice?.kind === 'checklist' ? choice.checked : {}
  const items = spec.items.map((item, i) => {
    const key = checkedKey(spec.items, i)
    return { ...item, key, done: checked[key] ?? item.checked }
  })
  return (
    <UiFigure data-testid="weft-ui-checklist" title={spec.title} aside={`${items.filter((item) => item.done).length} / ${items.length}`}>
      <div role="list" className="ui-checks">
        {items.map((item) => (
          <div key={item.key} role="listitem">
            <button type="button" role="checkbox" aria-checked={item.done} className="ui-check"
              onClick={() => change({ kind: 'checklist', checked: { ...checked, [item.key]: !item.done } })}>
              <span className="weft-tick" aria-hidden="true"><Check size={11} strokeWidth={3} /></span>
              <span className="ui-check-words">
                <span>{item.label}</span>
                {item.note && <small>{item.note}</small>}
              </span>
            </button>
          </div>
        ))}
      </div>
    </UiFigure>
  )
}

/** A few choices stand one under the other; more than that are picked from a list. */
const IN_SIGHT = 6

export function UiSelectList({ spec }: { spec: Spec<'select-list'> }) {
  const { locale } = useI18n()
  const group = useId()
  const [choice, change] = useUiChoice()
  const keys = optionKeys(spec.options)
  const chosen = choice?.kind === 'select-list' ? keys.indexOf(choice.optionKey) : -1
  const index = chosen >= 0 ? chosen : Math.max(0, spec.options.findIndex((o) => o.selected))
  const active = spec.options[index]
  const label = spec.title || spec.placeholder || (locale === 'zh-CN' ? '选择一项' : 'Choose an option')
  const pick = (optionKey: string) => change({ kind: 'select-list', optionKey })
  return (
    <UiFigure data-testid="weft-ui-select-list" title={spec.title}>
      {spec.description && <div className="ui-result-detail">{spec.description}</div>}
      {spec.options.length <= IN_SIGHT ? (
        <div role="radiogroup" aria-label={label} className="ui-choices">
          {spec.options.map((o, i) => (
            <label key={keys[i]} className="ui-choice">
              <input type="radio" name={group} checked={i === index} onChange={() => pick(keys[i])} />
              <span className="ui-choice-words">
                <span>{o.label}{o.badge && <em>{o.badge}</em>}</span>
                {o.description && <small data-testid={i === index ? 'weft-ui-select-detail' : undefined}>{o.description}</small>}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <>
          <CustomSelect dataTestId="weft-ui-select-trigger" menuTestId="weft-ui-select-menu" ariaLabel={label} className="ui-choice-list"
            options={spec.options.map((o, i) => ({ ...o, value: keys[i] }))} value={keys[index] ?? ''} placeholder={spec.placeholder} onChange={pick} />
          {active?.description && <div data-testid="weft-ui-select-detail" className="ui-result-detail">{active.description}</div>}
        </>
      )}
    </UiFigure>
  )
}
