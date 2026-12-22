import { useMemo, useRef, useState } from 'react'
import { ChevronRight, Plus, SlidersHorizontal, X } from 'lucide-react'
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

const GHOST_BTN =
  // 44px touch target on phones (where the panel is tapped), the quiet 24px chip from 768px up.
  'inline-flex h-6 items-center gap-1 rounded-[7px] px-1.5 text-[11px] font-medium text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] cursor-pointer max-md:h-11 max-md:px-2.5'

/**
 * Notion-style property table for the document's leading YAML frontmatter (M19). It owns that block
 * on `/build`: the Live editor hides its raw frontmatter card, and every edit here is a line-level
 * patch of the Markdown (`yamlFrontmatter.ts`) routed through the host's unified undo — so comments,
 * unknown keys and the `icon` / `cover_y` presentation keys are never touched. With no properties it
 * is a single quiet "+ Add property" affordance.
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
        className={`weft-doc-measure mx-auto w-full max-w-[820px] shrink-0 pt-2 pr-6 pl-14 ${className}`}
      >
        <div className="inline-flex items-center gap-1">
          <button type="button" data-testid="doc-properties-add" onClick={handleAdd} className={GHOST_BTN}>
            <Plus className="h-3 w-3" />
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
    <section
      data-testid="doc-properties"
      data-state={open ? 'open' : 'collapsed'}
      role="group"
      aria-label={dt('propsTitle')}
      className={`weft-doc-measure weft-properties-card mx-auto w-full max-w-[820px] shrink-0 pt-3 pr-6 pl-14 ${className}`}
    >
      <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg-surface)]">
        <header className="flex h-8 items-center gap-1 px-1.5">
          <button
            type="button"
            data-testid="doc-properties-toggle"
            aria-expanded={open}
            aria-label={open ? dt('propsCollapse') : dt('propsExpand')}
            onClick={() => setCollapsed(open)}
            className={`${GHOST_BTN} !text-[var(--ink-2)]`}
          >
            <ChevronRight className={`h-3 w-3 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
            <SlidersHorizontal className="h-3 w-3" />
            <span className="font-semibold">{dt('propsTitle')}</span>
            <span
              data-testid="doc-properties-count"
              className="rounded-full bg-[var(--bg-well)] px-1.5 py-px font-mono text-[10px] tabular-nums text-[var(--ink-3)]"
            >
              {properties.length}
            </span>
          </button>
          <span className="flex-1" />
          {!readOnly && open && (
            <div className="flex items-center gap-0.5">
              <PropertyPresetMenu
                doc={doc}
                onApply={handleApplyPreset}
                onApplyCustom={handleApplyCustomPreset}
                buttonClassName={GHOST_BTN}
              />
              <button type="button" data-testid="doc-properties-add" onClick={handleAdd} className={GHOST_BTN}>
                <Plus className="h-3 w-3" />
                <span>{dt('propsAdd')}</span>
              </button>
            </div>
          )}
        </header>

        {open && (
          <div data-testid="doc-properties-rows" className="border-t border-[var(--line)] px-1.5 py-1.5">
            {properties.map((prop) => {
              const type = typeOf(prop)
              const Icon = PROPERTY_TYPE_ICON[type]
              const typeOpen = typeOpenKey === prop.key
              const error = keyError?.key === prop.key ? keyError.message : null
              return (
                <div
                  key={prop.key}
                  data-testid={`doc-property-${prop.key}`}
                  data-type={type}
                  className="group/prop grid grid-cols-[minmax(0,6.5rem)_minmax(0,1fr)_1.5rem] items-start gap-x-1.5 rounded-[8px] px-1 py-px hover:bg-[var(--bg-hover)]/40 sm:grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_1.75rem]"
                >
                  <div className="flex min-w-0 items-center gap-0.5">
                    <button
                      type="button"
                      data-testid={`doc-property-type-${prop.key}`}
                      aria-label={dt('propsTypeLabel', { type: dt(TYPE_LABEL[type]) })}
                      title={dt(TYPE_LABEL[type])}
                      aria-expanded={typeOpen}
                      disabled={readOnly || prop.opaque}
                      onClick={() => setTypeOpenKey(typeOpen ? null : prop.key)}
                      className="flex h-7 w-6 shrink-0 items-center justify-center rounded-[6px] text-[var(--ink-3)] transition-colors hover:bg-[var(--bg-hover)] hover:text-[var(--ink)] disabled:cursor-default disabled:hover:bg-transparent cursor-pointer"
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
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
                        if (e.key === 'Escape') e.currentTarget.value = prop.key
                        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
                      }}
                      className="h-7 min-w-0 flex-1 truncate rounded-[6px] border border-transparent bg-transparent px-1 text-[12px] text-[var(--ink-2)] transition-colors hover:bg-[var(--bg-hover)] focus:border-[var(--line-strong)] focus:bg-[var(--bg-surface)] focus:text-[var(--ink)] focus:outline-none read-only:cursor-default read-only:hover:bg-transparent"
                    />
                  </div>

                  {prop.opaque ? (
                    <span
                      data-testid={`doc-property-value-${prop.key}`}
                      data-type="structured"
                      title={dt('propsStructured')}
                      className="block min-w-0 truncate px-1.5 py-1 text-[12px] leading-5 text-[var(--ink-3)]"
                    >
                      {prop.display || '…'}
                    </span>
                  ) : (
                    <PropertyValueEditor
                      propKey={prop.key}
                      type={type}
                      value={prop.value as PropertyValue}
                      readOnly={readOnly}
                      onChange={(value) =>
                        commit((prev) => setProperty(prev, prop.key, value, type), 'propsUndoEdit', `prop:${prop.key}`)
                      }
                    />
                  )}

                  {!readOnly ? (
                    <button
                      type="button"
                      data-testid={`doc-property-remove-${prop.key}`}
                      aria-label={dt('propsRemove', { key: prop.key })}
                      title={dt('propsRemove', { key: prop.key })}
                      onClick={() => handleRemove(prop.key)}
                      className="flex h-7 w-6 items-center justify-center rounded-[6px] text-[var(--ink-3)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-[var(--danger)] focus-visible:opacity-100 focus-visible:outline-none group-hover/prop:opacity-100 max-md:opacity-60 cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  ) : (
                    <span />
                  )}

                  {error && (
                    <p role="alert" data-testid={`doc-property-error-${prop.key}`} className="col-span-3 px-8 pb-1 text-[11px] text-[var(--danger)]">
                      {error}
                    </p>
                  )}
                  {typeOpen && (
                    <div role="menu" aria-label={dt('propsTypeLabel', { type: dt(TYPE_LABEL[type]) })} className="col-span-3 flex flex-wrap gap-1 pt-0.5 pb-1.5 pl-7">
                      {PROPERTY_TYPES.map((candidate) => {
                        const CandidateIcon = PROPERTY_TYPE_ICON[candidate]
                        return (
                          <button
                            key={candidate}
                            type="button"
                            role="menuitemradio"
                            aria-checked={candidate === type}
                            data-testid={`doc-property-type-option-${prop.key}-${candidate}`}
                            onClick={() => handlePickType(prop.key, candidate)}
                            className={`inline-flex h-6 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors cursor-pointer ${
                              candidate === type
                                ? 'border-[var(--line-strong)] bg-[var(--bg-well)] font-medium text-[var(--ink)]'
                                : 'border-[var(--line)] text-[var(--ink-2)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                            }`}
                          >
                            <CandidateIcon className="h-3 w-3" />
                            <span>{dt(TYPE_LABEL[candidate])}</span>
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
      </div>
    </section>
  )
}
