import { useState, type KeyboardEvent } from 'react'
import { Calendar, CheckSquare, ExternalLink, Hash, Link2, Tags, Type, X, type LucideIcon } from 'lucide-react'
import { Tooltip } from '../ui/Tooltip'
import { useDocsT } from '../../i18n/m18DocsCopy'
import { DATE_ONLY_RE, type PropertyType, type PropertyValue } from './yamlFrontmatter'

export const PROPERTY_TYPE_ICON: Record<PropertyType, LucideIcon> = {
  text: Type,
  number: Hash,
  date: Calendar,
  tags: Tags,
  checkbox: CheckSquare,
  url: Link2,
}

const FIELD = 'weft-doc-prop-field'

interface EditorProps {
  propKey: string
  type: PropertyType
  value: PropertyValue
  readOnly: boolean
  onChange: (value: PropertyValue) => void
}

/** Tag chips + a trailing input: Enter / comma adds, Backspace on an empty input removes the last. */
function TagsEditor({ propKey, value, readOnly, onChange }: Omit<EditorProps, 'type'>) {
  const dt = useDocsT()
  const tags = Array.isArray(value) ? value : []
  const [draft, setDraft] = useState('')

  const add = (raw: string) => {
    const next = raw.replace(/^#/, '').trim()
    if (next && !tags.includes(next)) onChange([...tags, next])
    setDraft('')
  }
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
      onChange(tags.slice(0, -1))
    }
  }

  return (
    <div className="flex min-h-[30px] flex-wrap items-center gap-1 px-1 py-0.5 max-md:gap-2">
      {tags.map((tag) => (
        <span
          key={tag}
          data-testid={`doc-property-tag-${propKey}-${tag}`}
          className="inline-flex h-[24px] max-w-full items-center max-md:h-auto max-md:min-h-11 gap-0.5 rounded-full bg-[var(--bg-well)] pr-1 pl-2.5 text-[12px] text-[var(--ink)]"
        >
          <span className="min-w-0 wrap-anywhere">{tag}</span>
          {!readOnly && (
            <Tooltip label={dt('propsTagRemove', { tag })}>
              <button
                type="button"
                aria-label={dt('propsTagRemove', { tag })}
                onClick={() => onChange(tags.filter((t) => t !== tag))}
                className="flex h-[18px] w-[18px] shrink-0 items-center max-md:size-11 justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-active)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </Tooltip>
          )}
        </span>
      ))}
      {!readOnly && (
        <input
          data-testid={`doc-property-tag-input-${propKey}`}
          value={draft}
          placeholder={tags.length === 0 ? dt('propsTagAdd') : ''}
          aria-label={dt('propsTagAdd')}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => add(draft)}
          className="weft-bare-input h-6 min-w-[5rem] flex-1 max-md:!min-h-11 max-md:min-w-11 bg-transparent px-1 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
        />
      )}
    </div>
  )
}

/** One typed value control. Text-like types edit in place; every keystroke is one coalesced undo step. */
export function PropertyValueEditor({ propKey, type, value, readOnly, onChange }: EditorProps) {
  const dt = useDocsT()
  const testId = `doc-property-value-${propKey}`

  if (type === 'tags') {
    return (
      <div data-testid={testId} data-type="tags">
        <TagsEditor propKey={propKey} value={value} readOnly={readOnly} onChange={onChange} />
      </div>
    )
  }

  if (type === 'checkbox') {
    return (
      <label data-testid={testId} data-type="checkbox" className="flex h-7 items-center px-1.5 max-md:h-11">
        <input
          type="checkbox"
          data-testid={`doc-property-checkbox-${propKey}`}
          aria-label={propKey}
          checked={value === true}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.checked)}
          className="h-3.5 w-3.5 rounded-[3px] accent-[var(--signal)] cursor-pointer disabled:cursor-default"
        />
      </label>
    )
  }

  const text = typeof value === 'string' ? value : ''
  if (type === 'date') {
    // A date with a time part (`2026-12-11T09:30`) is not an <input type=date> value: edit it as text.
    const plain = text === '' || DATE_ONLY_RE.test(text)
    return (
      <div data-testid={testId} data-type="date">
        <input
          type={plain ? 'date' : 'text'}
          data-testid={`doc-property-input-${propKey}`}
          aria-label={propKey}
          value={text}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
          className={`${FIELD} [color-scheme:inherit]`}
        />
      </div>
    )
  }

  return (
    <div data-testid={testId} data-type={type} className="flex items-center gap-1 max-md:gap-2">
      <input
        type={type === 'number' ? 'number' : 'text'}
        step={type === 'number' ? 'any' : undefined}
        inputMode={type === 'number' ? 'decimal' : type === 'url' ? 'url' : undefined}
        data-testid={`doc-property-input-${propKey}`}
        aria-label={propKey}
        value={text}
        disabled={readOnly}
        placeholder={type === 'url' ? 'https://' : dt('propsValueEmpty')}
        onChange={(e) => onChange(e.target.value)}
        className={FIELD}
      />
      {type === 'url' && /^https?:\/\/\S+$/i.test(text) && (
        <Tooltip label={dt('propsOpenLink')}>
          <a
            href={text}
            target="_blank"
            rel="noopener noreferrer"
            data-testid={`doc-property-open-${propKey}`}
            aria-label={dt('propsOpenLink')}
            className="flex h-6 w-6 shrink-0 max-md:size-11 items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)]"
          >
            <ExternalLink className="h-3 w-3" />
          </a>
        </Tooltip>
      )}
    </div>
  )
}
