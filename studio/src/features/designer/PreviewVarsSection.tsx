import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bookmark, Eraser, Layers, Plus, Trash2 } from 'lucide-react'
import { getCollection, listAssets, listCollections } from '../../api/endpoints/vault'
import type { InputSpecDTO } from '../../api/types.gen'
import { Button } from '../../components/ui/Button'
import { useI18n } from '../../i18n'
import { queryKeys } from '../../state/queryClient'
import { useUIStore, type PreviewVarPreset } from '../../state/ui'
import { collectionToBindingsPayload } from '../vault/kitHelpers'

const EMPTY_PRESETS: readonly PreviewVarPreset[] = []

interface PreviewVarsSectionProps {
  scopeKey: string
  fieldNames: string[]
  inputByName: ReadonlyMap<string, InputSpecDTO>
  missingFields?: string[]
}

export function PreviewVarsSection({
  scopeKey,
  fieldNames,
  inputByName,
  missingFields,
}: PreviewVarsSectionProps) {
  const { t } = useI18n()
  const savedVars = useUIStore((s) => s.previewVars[scopeKey])
  const rawPresets = useUIStore((s) => s.previewPresets[scopeKey])
  const presets = rawPresets ?? EMPTY_PRESETS
  const pendingKitBindingsJson = useUIStore((s) => s.pendingKitBindingsJson)
  const setPendingKitBindingsJson = useUIStore((s) => s.setPendingKitBindingsJson)
  const setPreviewVar = useUIStore((s) => s.setPreviewVar)
  const setPreviewVarsBatch = useUIStore((s) => s.setPreviewVarsBatch)
  const clearPreviewVars = useUIStore((s) => s.clearPreviewVars)
  const savePreviewPreset = useUIStore((s) => s.savePreviewPreset)
  const deletePreviewPreset = useUIStore((s) => s.deletePreviewPreset)
  const pushToast = useUIStore((s) => s.pushToast)

  const [presetInputOpen, setPresetInputOpen] = useState(false)
  const [presetName, setPresetName] = useState('')
  const [injectingKit, setInjectingKit] = useState(false)

  const hasReferenceBindingsField = fieldNames.includes('reference_bindings_json')

  const kitsQuery = useQuery({
    queryKey: queryKeys.vaultCollections('subject_kit'),
    queryFn: ({ signal }) => listCollections({ kind: 'subject_kit' }, signal),
    enabled: hasReferenceBindingsField,
  })

  const handleInjectSubjectKit = async (collectionId: string) => {
    if (!collectionId) return
    setInjectingKit(true)
    try {
      const [col, assetsRes] = await Promise.all([getCollection(collectionId), listAssets({})])
      const assetsById = new Map(assetsRes.items.map((a) => [a.id, a]))
      const payload = collectionToBindingsPayload(col, assetsById)
      setPreviewVar(scopeKey, 'reference_bindings_json', JSON.stringify(payload, null, 2))
      pushToast({
        tone: 'success',
        title: `${t('designer.fillFromKit')}: ${col.name}`,
        description: `${payload.bindings.length} slot binding(s)`,
      })
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Failed to load Subject Kit',
        description: err instanceof Error ? err.message : String(err),
      })
    } finally {
      setInjectingKit(false)
    }
  }

  const handleSavePreset = (e: React.FormEvent) => {
    e.preventDefault()
    if (!presetName.trim()) return
    const trimmed = presetName.trim()
    savePreviewPreset(scopeKey, trimmed, savedVars ?? {})
    setPresetName('')
    setPresetInputOpen(false)
    pushToast({ tone: 'success', title: `${t('designer.presets')}: ${trimmed}` })
  }

  const kits = kitsQuery.data?.items ?? []

  return (
    <div className="max-h-[46%] space-y-2.5 overflow-y-auto border-b border-[var(--border-hairline)] p-3">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          {t('designer.testVariables', { count: fieldNames.length })}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPresetInputOpen((v) => !v)}
            title={t('designer.savePreset')}
            className="inline-flex items-center gap-0.5 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-1.5 py-0.5 text-[10px] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            <Plus className="h-2.5 w-2.5" />
            {t('designer.savePreset')}
          </button>
          {savedVars && Object.keys(savedVars).length > 0 && (
            <button
              type="button"
              onClick={() => clearPreviewVars(scopeKey)}
              title={t('designer.clearVars')}
              className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <Eraser className="h-2.5 w-2.5" />
              {t('designer.clearVars')}
            </button>
          )}
        </div>
      </div>

      {presetInputOpen && (
        <form onSubmit={handleSavePreset} className="flex items-center gap-1">
          <input
            value={presetName}
            onChange={(e) => setPresetName(e.target.value)}
            placeholder={t('designer.presetPlaceholder')}
            className="h-6 min-w-0 flex-1 rounded border border-[var(--border-strong)] bg-[var(--bg-input)] px-2 text-[11px] text-[var(--text-primary)] focus:outline-none"
          />
          <Button type="submit" size="xs" variant="primary" disabled={!presetName.trim()}>
            OK
          </Button>
        </form>
      )}

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center gap-1">
          {presets.map((p) => (
            <span
              key={p.id}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-0.5 pl-1.5 pr-1 text-[10px]"
            >
              <button
                type="button"
                onClick={() => {
                  clearPreviewVars(scopeKey)
                  setPreviewVarsBatch(scopeKey, p.vars)
                }}
                className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Bookmark className="h-2.5 w-2.5 text-[var(--info)]" />
                <span>{p.name}</span>
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${p.name}`}
                onClick={() => deletePreviewPreset(scopeKey, p.id)}
                className="rounded p-0.5 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
              >
                <Trash2 className="h-2.5 w-2.5" />
              </button>
            </span>
          ))}
        </div>
      )}

      {hasReferenceBindingsField && pendingKitBindingsJson && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-[var(--info-border)] bg-[var(--info-bg)] px-2.5 py-1.5 text-[11px] text-[var(--info)]">
          <span className="truncate">{t('designer.pendingKitBanner')}</span>
          <Button
            size="xs"
            variant="primary"
            onClick={() => {
              setPreviewVar(scopeKey, 'reference_bindings_json', pendingKitBindingsJson)
              setPendingKitBindingsJson(null)
            }}
          >
            {t('designer.applyPendingKit')}
          </Button>
        </div>
      )}

      {hasReferenceBindingsField && kits.length > 0 && (
        <div className="flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-2 py-1.5">
          <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--info)]" />
          <select
            aria-label={t('designer.fillFromKit')}
            disabled={injectingKit}
            defaultValue=""
            onChange={(e) => {
              const val = e.target.value
              e.target.value = ''
              if (val) void handleInjectSubjectKit(val)
            }}
            className="h-6 min-w-0 flex-1 bg-transparent text-[11px] text-[var(--text-primary)] focus:outline-none cursor-pointer"
          >
            <option value="">{t('designer.selectKit')}</option>
            {kits.map((kit) => (
              <option key={kit.id} value={kit.id}>
                {kit.name} ({kit.items?.length ?? 0})
              </option>
            ))}
          </select>
        </div>
      )}

      {fieldNames.length === 0 ? (
        <div className="text-[11px] text-[var(--text-muted)]">{t('designer.noPlaceholders')}</div>
      ) : (
        fieldNames.map((name) => {
          const spec = inputByName.get(name)
          const current = savedVars?.[name] ?? ''
          const isMissing = missingFields?.includes(name)
          return (
            <div key={name} className="space-y-0.5">
              <div className="flex items-center justify-between gap-1 text-[11px]">
                <label
                  htmlFor={`preview-var-${name}`}
                  className="truncate font-mono text-[var(--text-secondary)]"
                >
                  {name}
                  {spec?.required && <span className="ml-0.5 text-[var(--amber)]">*</span>}
                </label>
                <span className="font-mono text-[10px] text-[var(--text-muted)]">
                  {spec?.type ?? 'undeclared'}
                </span>
              </div>
              {spec?.type === 'enum' && spec.enum && spec.enum.length > 0 ? (
                <select
                  id={`preview-var-${name}`}
                  value={current}
                  onChange={(e) => setPreviewVar(scopeKey, name, e.target.value)}
                  className={`w-full rounded border bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] focus:outline-none ${
                    isMissing ? 'border-[var(--amber-border)]' : 'border-[var(--border-strong)]'
                  }`}
                >
                  <option value="">-- select --</option>
                  {spec.enum.map((opt) => (
                    <option key={String(opt)} value={String(opt)}>
                      {String(opt)}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id={`preview-var-${name}`}
                  value={current}
                  onChange={(e) => setPreviewVar(scopeKey, name, e.target.value)}
                  placeholder={
                    spec?.examples?.[0]
                      ? String(spec.examples[0])
                      : spec?.default !== undefined
                        ? String(spec.default)
                        : `Enter ${name}…`
                  }
                  className={`w-full rounded border bg-[var(--bg-input)] px-2 py-1 font-mono text-[11px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none ${
                    isMissing ? 'border-[var(--amber-border)]' : 'border-[var(--border-strong)]'
                  }`}
                />
              )}
            </div>
          )
        })
      )}
    </div>
  )
}
