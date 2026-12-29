import { useMemo, useRef, useState } from 'react'
import { ChevronRight, Plus, X } from 'lucide-react'
import { Tooltip } from '../ui/Tooltip'
import { useDocsT, type M18DocsKey } from '../../i18n/m18DocsCopy'
import { useM20EditorT } from '../../i18n/m20EditorCopy'
import {
  applyCustomPropertyPreset,
  applyPropertyPreset,
  PropertyPresetMenu,
  type CustomPropertyPreset,
  type PropertyPresetId,
} from './PropertyPresetMenu'
import { PROPERTY_TYPE_ICON, PropertyValueEditor } from './PropertyValueEditors'
import {
  addProperty,
  changePropertyType,
  isValidPropertyKey,
  listProperties,
  nextPropertyKey,
  PROPERTY_TYPES,
  removeProperty,
  renameProperty,
  sanitizePropertyKey,
  setProperty,
  type PropertyType,
  type PropertyValue,
  type YamlProperty,
} from './yamlFrontmatter'

/** The host's unified-undo `commitDoc`: the updater receives the freshest document, so quick edits chain. */
export type PropertiesCommit = (update: (prev: string) => string, label: string, channel: string) => void

export interface DocumentPropertiesPanelProps {
  /** The full Markdown document; the panel reads and patches its leading `---` YAML block. */
  doc: string
  readOnly?: boolean
  onCommit: PropertiesCommit
  className?: string
}

const TYPE_LABEL: Record<PropertyType, M18DocsKey> = {
  text: 'propsTypeText',
  number: 'propsTypeNumber',
  date: 'propsTypeDate',
  tags: 'propsTypeTags',
  checkbox: 'propsTypeCheckbox',
  url: 'propsTypeUrl',
}

const GHOST_BTN = 'weft-tool !h-[30px] !px-2.5 !text-[var(--ink-3)] hover:!text-[var(--ink)] max-md:!h-11'

/**
 * The document's leading YAML as rows under its title: name on the left, value on the right, nothing drawn around them.
 * It owns that block on `/build` — the Live editor hides its raw form — and every edit is a line-level patch
 * (`yamlFrontmatter.ts`) through the host's undo, so comments, unknown keys and `icon` / `cover_y` stay untouched. With no
 * properties there is only a way to add one, shown when the pointer is near.
 */
export function DocumentPropertiesPanel({ doc, readOnly = false, onCommit, className = '' }: DocumentPropertiesPanelProps) {
  const dt = useDocsT()
  const mt = useM20EditorT()
  const properties = useMemo(() => listProperties(doc), [doc])
  const [collapsed, setCollapsed] = useState<boolean | null>(null)
  const [typeOpenKey, setTypeOpenKey] = useState<string | null>(null)
  const [overrides, setOverrides] = useState<Record<string, PropertyType>>({})
  const [keyError, setKeyError] = useState<{ key: string; message: string } | null>(null)
  const opSeq = useRef(0)
  const pendingFocus = useRef<string | null>(null)

  const open = collapsed === null ? properties.length > 0 : !collapsed
  /** Partial / empty values read back as text, so a type the author picked sticks until a value proves otherwise. */
  const typeOf = (p: YamlProperty): PropertyType => (p.type === 'text' && !p.opaque && overrides[p.key]) || p.type

  const commit = (update: (prev: string) => string, label: M18DocsKey, channel?: string) =>
    onCommit(update, dt(label), channel ?? `prop-op-${(opSeq.current += 1)}`)

  const dropOverride = (key: string) =>
    setOverrides((prev) => {
      if (!(key in prev)) return prev
      const { [key]: _removed, ...rest } = prev
      return rest
    })

  const handleAdd = () => {
    if (readOnly) return
    const key = nextPropertyKey(doc)
    pendingFocus.current = key
    setCollapsed(false)
    setKeyError(null)
    commit((prev) => addProperty(prev, key, 'text'), 'propsUndoAdd')
  }

  const handleRename = (from: string, input: HTMLInputElement) => {
    const next = sanitizePropertyKey(input.value)
    input.value = from
    if (next === from) return
    if (!isValidPropertyKey(next)) return setKeyError({ key: from, message: dt('propsKeyInvalid') })
    if (properties.some((p) => p.key === next)) return setKeyError({ key: from, message: dt('propsKeyTaken') })
    setKeyError(null)
    setOverrides((prev) => (from in prev ? { ...prev, [next]: prev[from] } : prev))
    dropOverride(from)
    commit((prev) => renameProperty(prev, from, next), 'propsUndoRename')
  }

  const handlePickType = (key: string, type: PropertyType) => {
    setOverrides((prev) => ({ ...prev, [key]: type }))
    setTypeOpenKey(null)
    commit((prev) => changePropertyType(prev, key, type), 'propsUndoType')
  }

  const handleRemove = (key: string) => {
    dropOverride(key)
    setTypeOpenKey(null)
    commit((prev) => removeProperty(prev, key), 'propsUndoRemove')
  }

  const handleApplyPreset = (presetId: PropertyPresetId, label: string) => {
    if (readOnly) return
    setCollapsed(false)
    setKeyError(null)
    onCommit(
      (prev) => applyPropertyPreset(prev, presetId),
      mt('props.presetApplied', { name: label }),
      `prop-preset-${presetId}`,
    )
  }

  const handleApplyCustomPreset = (preset: CustomPropertyPreset) => {
    if (readOnly) return
    setCollapsed(false)
    setKeyError(null)
    onCommit(
      (prev) => applyCustomPropertyPreset(prev, preset),
      mt('props.presetApplied', { name: preset.label }),
      `prop-preset-${preset.id}`,
    )
  }

  if (properties.length === 0) {
    if (readOnly) return null
    return (
      <section
        data-testid="doc-properties"
        data-state="empty"
        className={`weft-doc-column shrink-0 ${className}`}
      >
        <div className="-ml-2.5 flex flex-wrap items-center gap-0.5 max-md:gap-2">
          <button type="button" data-testid="doc-properties-add" onClick={handleAdd} className={GHOST_BTN}>
            <Plus size={14} />
            <span>{dt('propsAdd')}</span>
          </button>
          <PropertyPresetMenu
            doc={doc}
            onApply={handleApplyPreset}
            onApplyCustom={handleApplyCustomPreset}
            buttonClassName={GHOST_BTN}
          />
        </div>
      </section>
    )
  }

  return (
    <section data-testid="doc-properties" data-state={open ? 'open' : 'collapsed'} role="group" aria-label={dt('propsTitle')} className={`weft-doc-column weft-doc-props shrink-0 ${className}`}>
      <header>
        <button type="button" data-testid="doc-properties-toggle" aria-expanded={open} aria-label={open ? dt('propsCollapse') : dt('propsExpand')} onClick={() => setCollapsed(open)}>
          {dt('propsTitle')}
          <span data-testid="doc-properties-count" className="tabular-nums">{properties.length}</span>
          <ChevronRight size={14} className={`transition-transform duration-[var(--dur-micro)] ${open ? 'rotate-90' : ''}`} />
        </button>
        {!readOnly && open && (
          <span className="weft-doc-props-tools">
            <button type="button" data-testid="doc-properties-add" onClick={handleAdd} className={GHOST_BTN}><Plus size={14} />{dt('propsAdd')}</button>
            <PropertyPresetMenu doc={doc} onApply={handleApplyPreset} onApplyCustom={handleApplyCustomPreset} buttonClassName={GHOST_BTN} />
          </span>
        )}
      </header>

      {open && (
        <div data-testid="doc-properties-rows">
          {properties.map((prop) => {
            const type = typeOf(prop)
            const Icon = PROPERTY_TYPE_ICON[type]
            const typeLabel = dt('propsTypeLabel', { type: dt(TYPE_LABEL[type]) })
            const removeLabel = dt('propsRemove', { key: prop.key })
            const typeOpen = typeOpenKey === prop.key
            const error = keyError?.key === prop.key ? keyError.message : null
            return (
              <div key={prop.key} data-testid={`doc-property-${prop.key}`} data-type={type} className="weft-doc-prop">
                <div className="flex min-w-0 items-center">
                  <Tooltip label={typeLabel}>
                    <button type="button" data-testid={`doc-property-type-${prop.key}`} aria-label={typeLabel} aria-expanded={typeOpen}
                      disabled={readOnly || prop.opaque} onClick={() => setTypeOpenKey(typeOpen ? null : prop.key)} className="weft-icon-btn disabled:!opacity-100" data-size="sm">
                      <Icon size={14} />
                    </button>
                  </Tooltip>
                  <input
                    key={prop.key}
                    ref={(el) => {
                      if (el && pendingFocus.current === prop.key) {
                        pendingFocus.current = null
                        queueMicrotask(() => {
                          el.focus()
                          el.select()
                        })
                      }
                    }}
                    data-testid={`doc-property-key-${prop.key}`}
                    aria-label={dt('propsKeyLabel')}
                    aria-invalid={error ? true : undefined}
                    defaultValue={prop.key}
                    readOnly={readOnly}
                    spellCheck={false}
                    onBlur={(e) => handleRename(prop.key, e.currentTarget)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return
                      if (e.key === 'Escape') e.currentTarget.value = prop.key
                      if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                    }}
                    className="weft-doc-prop-field truncate !text-[var(--ink-3)] focus:!text-[var(--ink)]"
                  />
                </div>

                {prop.opaque ? (
                  <span data-testid={`doc-property-value-${prop.key}`} data-type="structured" title={dt('propsStructured')} className="block min-w-0 truncate px-1.5 leading-[30px] text-[var(--ink-3)]">{prop.display || '…'}</span>
                ) : (
                  <PropertyValueEditor propKey={prop.key} type={type} value={prop.value as PropertyValue} readOnly={readOnly}
                    onChange={(value) => commit((prev) => setProperty(prev, prop.key, value, type), 'propsUndoEdit', `prop:${prop.key}`)} />
                )}

                {readOnly ? <span /> : (
                  <Tooltip label={removeLabel}>
                    <button type="button" data-testid={`doc-property-remove-${prop.key}`} aria-label={removeLabel} onClick={() => handleRemove(prop.key)} className="weft-icon-btn weft-doc-prop-x" data-size="sm"><X size={14} /></button>
                  </Tooltip>
                )}
                {error && <p role="alert" data-testid={`doc-property-error-${prop.key}`} className="col-span-3 pb-1 pl-[26px] text-[12px] leading-[18px] text-[var(--danger)]">{error}</p>}
                {typeOpen && (
                  <div role="menu" aria-label={typeLabel} className="col-span-3 flex flex-wrap gap-1 pb-2 pl-[26px] max-md:gap-2 max-md:pl-0">
                    {PROPERTY_TYPES.map((candidate) => {
                      const CandidateIcon = PROPERTY_TYPE_ICON[candidate]
                      return (
                        <button key={candidate} type="button" role="menuitemradio" aria-checked={candidate === type} aria-pressed={candidate === type} data-testid={`doc-property-type-option-${prop.key}-${candidate}`} onClick={() => handlePickType(prop.key, candidate)} className="weft-chip" data-size="sm">
                          <CandidateIcon size={13} />{dt(TYPE_LABEL[candidate])}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
