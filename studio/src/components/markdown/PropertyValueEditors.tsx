import { useState, type KeyboardEvent } from 'react'
import { Calendar, CheckSquare, ExternalLink, Hash, Link2, Tags, Type, X, type LucideIcon } from 'lucide-react'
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

const FIELD =
  'h-7 w-full min-w-0 rounded-[7px] border border-transparent bg-transparent px-1.5 text-[13px] text-[var(--ink)] placeholder:text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] focus:border-[var(--line-strong)] focus:bg-[var(--bg-surface)] focus:outline-none disabled:cursor-default disabled:hover:bg-transparent'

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
    if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
      e.preventDefault()
      add(draft)
    } else if (e.key === 'Backspace' && draft === '' && tags.length > 0) {
      onChange(tags.slice(0, -1))
    }
  }

  return (
    <div className="flex min-h-7 flex-wrap items-center gap-1 px-1 py-0.5">
      {tags.map((tag) => (
        <span
          key={tag}
          data-testid={`doc-property-tag-${propKey}-${tag}`}
          className="inline-flex items-center gap-0.5 rounded-full border border-[var(--line)] bg-[var(--bg-well)] py-px pr-1 pl-2 text-[12px] text-[var(--ink)]"
        >
          {tag}
          {!readOnly && (
            <button
              type="button"
              aria-label={dt('propsTagRemove', { tag })}
              onClick={() => onChange(tags.filter((t) => t !== tag))}
              className="flex h-4 w-4 items-center justify-center rounded-full text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] cursor-pointer"
            >
              <X className="h-2.5 w-2.5" />
            </button>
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
          className="h-6 min-w-[5rem] flex-1 bg-transparent px-1 text-[12px] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none"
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
      <div data-testid={testId} data-type="checkbox" className="flex h-7 items-center px-1.5">
        <input
          type="checkbox"
          data-testid={`doc-property-checkbox-${propKey}`}
          aria-label={propKey}
          checked={value === true}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.checked)}
          className="h-3.5 w-3.5 rounded-[3px] accent-[var(--signal)] cursor-pointer disabled:cursor-default"
        />
      </div>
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
    <div data-testid={testId} data-type={type} className="flex items-center gap-1">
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
        <a
          href={text}
          target="_blank"
          rel="noopener noreferrer"
          data-testid={`doc-property-open-${propKey}`}
          aria-label={dt('propsOpenLink')}
          title={dt('propsOpenLink')}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-3)] hover:bg-[var(--bg-hover)] hover:text-[var(--signal)]"
        >
          <ExternalLink className="h-3 w-3" />
        </a>
      )}
    </div>
  )
}
