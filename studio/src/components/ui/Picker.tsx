import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Check, Minus, Plus, Search } from 'lucide-react'
import { useI18n } from '../../i18n'
import { Popover, type PopoverProps } from './Popover'
import './picker.css'

export interface PickOption {
  id: string
  label: string
  /** Where it lies, for a list that is searched and so no longer a tree. */
  path?: string
  icon?: ReactNode
  hint?: ReactNode
  /** What it is about has this already: all of it, or a part of it. */
  has?: 'all' | 'some'
  /** How far it stands in, as long as nothing is typed. */
  depth?: number
  /** The headline it stands under, as long as nothing is typed. */
  group?: string
}

interface PickerProps extends Pick<PopoverProps, 'open' | 'onClose' | 'name' | 'label' | 'align' | 'side' | 'width' | 'testId'> {
  anchorRef: RefObject<HTMLElement | null>
  options: readonly PickOption[]
  placeholder: string
  /** Said when there is nothing to choose from and nothing was typed. */
  empty?: ReactNode
  onPick: (option: PickOption) => void
  onCreate?: (name: string) => void
  /** Stays open for the next one. */
  stay?: boolean
}

const SHOWN = 120
const plain = (text: string) => text.toLocaleLowerCase().replace(/^#/, '').trim()

/** The best match first: the same word, then words that begin like it, then words that hold it. */
function matching(options: readonly PickOption[], typed: string): PickOption[] {
  const word = plain(typed)
  if (!word) return [...options]
  const seen = new Set<string>()
  const score = (o: PickOption) => {
    const label = plain(o.label)
    if (label === word) return 0
    if (label.startsWith(word)) return 1
    if (label.includes(word)) return 2
    return o.path && plain(o.path).includes(word) ? 3 : 9
  }
  return options.map((o) => ({ o, at: score(o) })).filter(({ o, at }) => at < 9 && !seen.has(o.id) && seen.add(o.id)).sort((a, b) => a.at - b.at).map(({ o }) => o)
}

/** A list that is searched by typing, held at a button. The keyboard never leaves the field. */
export function Picker({ open, onClose, name, label, align = 'start', side, width = 260, testId, anchorRef, ...list }: PickerProps) {
  return (
    <Popover open={open} anchorRef={anchorRef} onClose={onClose} name={name} label={label} align={align} side={side} width={width} testId={testId} className="weft-picker">
      {open && <PickList {...list} label={label} onClose={() => { onClose(); anchorRef.current?.focus({ preventScroll: true }) }} />}
    </Popover>
  )
}

/** The list itself, for a dialog that is about nothing else. */
export function PickList({ options, placeholder, label, empty, onPick, onCreate, stay = false, quiet = false, onClose }: Omit<PickerProps, 'open' | 'name' | 'anchorRef'> & {
  /** It is part of a page and there all the time, so it does not take the keyboard until somebody goes there. */
  quiet?: boolean
}) {
  const zh = useI18n().locale === 'zh-CN'
  const id = useId()
  const [typed, setTyped] = useState('')
  const [at, setAt] = useState(0)
  const fieldRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const found = useMemo(() => matching(options, typed), [options, typed])
  const word = typed.trim().replace(/^#/, '')
  const fresh = Boolean(onCreate && word && !found.some((o) => plain(o.label) === plain(word)))
  const shown = found.slice(0, SHOWN)
  const count = shown.length + (fresh ? 1 : 0)
  const now = Math.min(at, count - 1)

  useEffect(() => { if (!quiet) fieldRef.current?.focus({ preventScroll: true }) }, [quiet])
  useEffect(() => { listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [now])

  const done = () => {
    if (!stay) return onClose()
    setTyped('')
    setAt(0)
    fieldRef.current?.focus({ preventScroll: true })
  }
  const choose = (i: number) => {
    if (i < 0) return
    if (i < shown.length) onPick(shown[i])
    else onCreate?.(word)
    done()
  }

  return (
    <>
      <label className="weft-picker-field">
        <Search size={14} strokeWidth={2} aria-hidden="true" />
        <input ref={fieldRef} value={typed} placeholder={placeholder} aria-label={label} spellCheck={false} role="combobox" aria-expanded="true" aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={now >= 0 ? `${id}-${now}` : undefined}
          onChange={(e) => { setTyped(e.target.value); setAt(0) }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
            if (step && count) { e.preventDefault(); setAt((now + step + count) % count) }
            else if (e.key === 'Enter') { e.preventDefault(); choose(now) }
            else if (e.key === 'Tab' && !quiet) { e.preventDefault(); onClose() }
          }} />
      </label>
      <div ref={listRef} id={`${id}-list`} role="listbox" aria-label={label} aria-multiselectable="true" className="weft-picker-list">
        {shown.map((o, i) => (
          <div key={`${o.group ?? ''}${o.id}`} role="presentation">
            {!word && o.group && o.group !== shown[i - 1]?.group && <p>{o.group}</p>}
            <button type="button" id={`${id}-${i}`} role="option" tabIndex={-1} aria-selected={o.has === 'all'} data-active={i === now || undefined} data-testid={`pick-${o.id}`} className="weft-picker-row"
              style={!word && o.depth ? { paddingLeft: 8 + o.depth * 16 } : undefined}
              onPointerMove={() => i !== now && setAt(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(i)}>
              {o.icon}
              <span><b>{o.label}</b>{word && o.path && o.path !== o.label && <small>{o.path}</small>}</span>
              {o.hint !== undefined && <i>{o.hint}</i>}
              {o.has && <em aria-hidden="true">{o.has === 'all' ? <Check size={14} strokeWidth={2.4} /> : <Minus size={14} strokeWidth={2.4} />}</em>}
              {o.has === 'some' && <span className="sr-only">{zh ? '部分已有' : 'some have it'}</span>}
            </button>
          </div>
        ))}
        {fresh && (
          <button type="button" id={`${id}-${shown.length}`} role="option" tabIndex={-1} aria-selected="false" data-active={now === shown.length || undefined} data-testid="pick-new" className="weft-picker-row"
            onPointerMove={() => setAt(shown.length)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(shown.length)}>
            <Plus size={15} strokeWidth={2} aria-hidden="true" /><span><b>{zh ? `新建「${word}」` : `New “${word}”`}</b></span>
          </button>
        )}
        {found.length > SHOWN && <p>{zh ? `还有 ${found.length - SHOWN} 个，输入名字来找` : `${found.length - SHOWN} more. Type to find them.`}</p>}
        {!count && <p>{word ? (zh ? '没有找到' : 'Nothing found') : empty}</p>}
      </div>
    </>
  )
}
